using System.Text.Json.Serialization;
using FluentValidation;
using FluentValidation.Results;
using LeaseBook.Modules.Directory.Contracts;
using LeaseBook.Modules.Directory.Domain;
using LeaseBook.Modules.Directory.Features.Shared;
using LeaseBook.SharedKernel;
using LeaseBook.SharedKernel.Cqrs;
using Microsoft.EntityFrameworkCore;

namespace LeaseBook.Modules.Directory.Features.Properties;

// A property takes no management-fee rate (ADR-018, #785): a client still sending the removed
// `mgmtFeeBps` gets a 400, not a property that silently drops it.
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record CreateProperty(
    Guid OwnerId, string Address, string? City, string? State, string? Zip) : ICommand<Guid>;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record UpdateProperty(
    Guid Id, string Address, string? City, string? State, string? Zip) : ICommand<bool>;

public sealed record TransferPropertyOwnership(
    Guid PropertyId, Guid ToOwnerId, DateOnly EffectiveDate, string SourceRef)
    : ICommand<PropertyOwnershipTransferResult?>;

public sealed record PropertyOwnershipTransferResult(
    Guid PropertyId, Guid FromOwnerId, Guid ToOwnerId, DateOnly EffectiveDate, Guid? DepositEntryId);

public sealed class CreatePropertyValidator : AbstractValidator<CreateProperty>
{
    public CreatePropertyValidator()
    {
        RuleFor(x => x.OwnerId).NotEmpty();
        RuleFor(x => x.Address).NotEmpty().MaximumLength(200);
        RuleFor(x => x.City).MaximumLength(100);
        RuleFor(x => x.State).MaximumLength(50);
        RuleFor(x => x.Zip).MaximumLength(20);
    }
}

public sealed class UpdatePropertyValidator : AbstractValidator<UpdateProperty>
{
    public UpdatePropertyValidator()
    {
        RuleFor(x => x.Id).NotEmpty();
        RuleFor(x => x.Address).NotEmpty().MaximumLength(200);
        RuleFor(x => x.City).MaximumLength(100);
        RuleFor(x => x.State).MaximumLength(50);
        RuleFor(x => x.Zip).MaximumLength(20);
    }
}

/// <summary>
/// A date after the organization's today is not refused here: every transfer moves the property's
/// held deposits through Accounting, whose guard refuses it as <c>posting_date_in_future</c> (#642), the
/// same answer any money dated after today gets.
/// </summary>
public sealed class TransferPropertyOwnershipValidator : AbstractValidator<TransferPropertyOwnership>
{
    public TransferPropertyOwnershipValidator()
    {
        RuleFor(command => command.PropertyId).NotEmpty();
        RuleFor(command => command.ToOwnerId).NotEmpty();
        RuleFor(command => command.EffectiveDate).NotEmpty();
        RuleFor(command => command.SourceRef).NotEmpty().MaximumLength(200);
    }
}

internal sealed class CreatePropertyHandler(DbContext db) : ICommandHandler<CreateProperty, Guid>
{
    public async Task<Guid> Handle(CreateProperty command, CancellationToken ct)
    {
        var property = new Property
        {
            Id = UuidV7.NewId(),
            OwnerId = command.OwnerId,
            Address = command.Address,
            City = command.City,
            State = command.State,
            Zip = command.Zip,
        };
        db.Set<Property>().Add(property);
        await db.SaveChangesAsync(ct);
        return property.Id;
    }
}

internal sealed class UpdatePropertyHandler(DbContext db) : ICommandHandler<UpdateProperty, bool>
{
    public async Task<bool> Handle(UpdateProperty command, CancellationToken ct)
    {
        var property = await db.Set<Property>().NotSystem().FirstOrDefaultAsync(p => p.Id == command.Id, ct);
        if (property is null)
        {
            return false;
        }

        property.Address = command.Address;
        property.City = command.City;
        property.State = command.State;
        property.Zip = command.Zip;
        await db.SaveChangesAsync(ct);
        return true;
    }
}

internal sealed class TransferPropertyOwnershipHandler(DbContext db, IPropertyDepositTransfer depositTransfer)
    : ICommandHandler<TransferPropertyOwnership, PropertyOwnershipTransferResult?>
{
    public async Task<PropertyOwnershipTransferResult?> Handle(
        TransferPropertyOwnership command,
        CancellationToken ct)
    {
        // Serialize ownership changes for this property. The lock lives to the end of the ambient
        // org transaction, so a competing transfer cannot read a stale current owner and append a
        // forked history row.
        var lockedPropertyId = await db.Database.SqlQuery<Guid>(
                $"""SELECT id AS "Value" FROM properties WHERE id = {command.PropertyId} AND NOT is_system FOR UPDATE""")
            .SingleOrDefaultAsync(ct);
        if (lockedPropertyId == Guid.Empty)
        {
            return null;
        }

        var existing = await db.Set<PropertyOwnershipTransfer>().AsNoTracking()
            .SingleOrDefaultAsync(transfer => transfer.SourceRef == command.SourceRef, ct);
        if (existing is not null)
        {
            if (existing.PropertyId != command.PropertyId
                || existing.ToOwnerId != command.ToOwnerId
                || existing.EffectiveDate != command.EffectiveDate)
            {
                throw Refused(
                    "sourceRef", "The source reference already identifies a different property ownership transfer.");
            }

            return new PropertyOwnershipTransferResult(
                existing.PropertyId,
                existing.FromOwnerId,
                existing.ToOwnerId,
                existing.EffectiveDate,
                DepositEntryId: null);
        }

        var property = await db.Set<Property>().NotSystem()
            .SingleOrDefaultAsync(item => item.Id == command.PropertyId, ct);
        if (property is null)
        {
            return null;
        }

        var ownerExists = await db.Set<Owner>().NotSystem()
            .AnyAsync(owner => owner.Id == command.ToOwnerId, ct);
        if (!ownerExists)
        {
            throw Refused("toOwnerId", "The succeeding owner does not exist in this organization.");
        }

        if (property.OwnerId == command.ToOwnerId)
        {
            throw Refused("toOwnerId", "The succeeding owner must differ from the current owner.");
        }

        var latestEffectiveDate = await db.Set<PropertyOwnershipTransfer>()
            .Where(transfer => transfer.PropertyId == property.Id)
            .OrderByDescending(transfer => transfer.EffectiveDate)
            .Select(transfer => (DateOnly?)transfer.EffectiveDate)
            .FirstOrDefaultAsync(ct);
        if (latestEffectiveDate is not null && command.EffectiveDate <= latestEffectiveDate)
        {
            throw Refused(
                "effectiveDate", "A property ownership transfer must be effective after its preceding transfer.");
        }

        var fromOwnerId = property.OwnerId;
        // Always called, deposits or none: it is also where a date after the organization's today is
        // refused (posting_date_in_future, #642), before anything here is written.
        var depositEntryId = await depositTransfer.TransferAsync(
            property.Id,
            fromOwnerId,
            command.ToOwnerId,
            command.EffectiveDate,
            command.SourceRef,
            ct);

        property.OwnerId = command.ToOwnerId;
        db.Set<PropertyOwnershipTransfer>().Add(new PropertyOwnershipTransfer
        {
            Id = UuidV7.NewId(),
            PropertyId = property.Id,
            FromOwnerId = fromOwnerId,
            ToOwnerId = command.ToOwnerId,
            EffectiveDate = command.EffectiveDate,
            SourceRef = command.SourceRef,
        });
        await db.SaveChangesAsync(ct);

        return new PropertyOwnershipTransferResult(
            property.Id, fromOwnerId, command.ToOwnerId, command.EffectiveDate, depositEntryId);
    }

    // A failure, not a bare message: the 400 body carries only failures, and the transfer screen shows
    // each refusal's reason inline (#555).
    private static ValidationException Refused(string field, string message) =>
        new([new ValidationFailure(field, message)]);
}
