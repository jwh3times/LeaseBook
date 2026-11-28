using FluentValidation;
using FluentValidation.Results;
using LeaseBook.Modules.Directory.Domain;
using LeaseBook.Modules.Directory.Features.Shared;
using LeaseBook.Modules.Directory.Persistence;
using LeaseBook.SharedKernel;
using LeaseBook.SharedKernel.Cqrs;
using Microsoft.EntityFrameworkCore;

namespace LeaseBook.Modules.Directory.Features.Leases;

public sealed record CreateLease(
    Guid TenantId, Guid UnitId, DateOnly? StartDate, DateOnly? EndDate,
    decimal Rent, decimal DepositRequired, string Status,
    // Late-fee per-lease overrides (WP-3 / NC §42-46). All optional; null = use org default.
    int? LateFeeRentDueDayOverride = null,
    int? LateFeeGraceDaysOverride = null,
    string? LateFeeKindOverride = null,
    decimal? LateFeeAmountOverride = null,
    int? LateFeeRateBpsOverride = null) : ICommand<Guid>;

public sealed record UpdateLease(
    Guid Id, Guid TenantId, Guid UnitId, DateOnly? StartDate, DateOnly? EndDate,
    decimal Rent, decimal DepositRequired, string Status,
    // Late-fee per-lease overrides (WP-3 / NC §42-46). All optional; null = use org default.
    int? LateFeeRentDueDayOverride = null,
    int? LateFeeGraceDaysOverride = null,
    string? LateFeeKindOverride = null,
    decimal? LateFeeAmountOverride = null,
    int? LateFeeRateBpsOverride = null) : ICommand<bool>;

public sealed class CreateLeaseValidator : AbstractValidator<CreateLease>
{
    public CreateLeaseValidator()
    {
        RuleFor(x => x.TenantId).NotEmpty();
        RuleFor(x => x.UnitId).NotEmpty();
        RuleFor(x => x.Rent).MoneyAmount();
        RuleFor(x => x.DepositRequired).MoneyAmount();
        RuleFor(x => x.Status).Must(v => LeaseStatusConverter.DbValues.Contains(v))
            .WithMessage($"Status must be one of: {string.Join(", ", LeaseStatusConverter.DbValues)}.");
        RuleFor(x => x.EndDate).GreaterThanOrEqualTo(x => x.StartDate)
            .When(x => x.StartDate.HasValue && x.EndDate.HasValue)
            .WithMessage("End date must be on or after the start date.");
        // An ended lease with no end date keeps charging rent: its term, not its status, decides the
        // dates it applies to (#784).
        RuleFor(x => x.EndDate).NotNull()
            .When(x => LeaseEndRule.IsEnded(x.Status))
            .WithMessage(LeaseEndRule.Message);

        // Per-lease late-fee overrides (WP-6). Same rules as the org defaults in UpdateOrgSettings —
        // these are a write path into money policy and were previously unvalidated, so an unknown
        // kind threw a 500 out of the converter and a negative fee persisted into the late-fee run.
        RuleFor(x => x.LateFeeRentDueDayOverride).RentDueDayValue();
        RuleFor(x => x.LateFeeGraceDaysOverride).LateFeeGraceDaysValue();
        RuleFor(x => x.LateFeeKindOverride).LateFeeKindValue();
        RuleFor(x => x.LateFeeAmountOverride).LateFeeAmountValue();
        RuleFor(x => x.LateFeeRateBpsOverride).LateFeeRateBpsValue();
    }
}

/// <summary>
/// The rule both lease validators share (#784): a lease saved as ended must say when its term ended.
/// Setting the lifecycle status alone leaves the term open, so the lease still applies to later
/// dates and the rent run keeps charging it.
/// </summary>
internal static class LeaseEndRule
{
    public const string Message =
        "An ended lease needs an end date. Without one its term stays open and rent keeps charging.";

    public static bool IsEnded(string? status) =>
        string.Equals(status, LeaseStatusConverter.ToDb(LeaseStatus.Ended), StringComparison.Ordinal);
}

public sealed class UpdateLeaseValidator : AbstractValidator<UpdateLease>
{
    public UpdateLeaseValidator()
    {
        RuleFor(x => x.Id).NotEmpty();
        RuleFor(x => x.TenantId).NotEmpty();
        RuleFor(x => x.UnitId).NotEmpty();
        RuleFor(x => x.Rent).MoneyAmount();
        RuleFor(x => x.DepositRequired).MoneyAmount();
        RuleFor(x => x.Status).Must(v => LeaseStatusConverter.DbValues.Contains(v))
            .WithMessage($"Status must be one of: {string.Join(", ", LeaseStatusConverter.DbValues)}.");
        RuleFor(x => x.EndDate).GreaterThanOrEqualTo(x => x.StartDate)
            .When(x => x.StartDate.HasValue && x.EndDate.HasValue)
            .WithMessage("End date must be on or after the start date.");
        RuleFor(x => x.EndDate).NotNull()
            .When(x => LeaseEndRule.IsEnded(x.Status))
            .WithMessage(LeaseEndRule.Message);

        // Identical to CreateLeaseValidator's — see the note there. The two are kept in lockstep
        // deliberately: an override settable on update but not create (or vice versa) is the same
        // asymmetry that let these through in the first place.
        RuleFor(x => x.LateFeeRentDueDayOverride).RentDueDayValue();
        RuleFor(x => x.LateFeeGraceDaysOverride).LateFeeGraceDaysValue();
        RuleFor(x => x.LateFeeKindOverride).LateFeeKindValue();
        RuleFor(x => x.LateFeeAmountOverride).LateFeeAmountValue();
        RuleFor(x => x.LateFeeRateBpsOverride).LateFeeRateBpsValue();
    }
}

internal sealed class CreateLeaseHandler(DbContext db) : ICommandHandler<CreateLease, Guid>
{
    public async Task<Guid> Handle(CreateLease command, CancellationToken ct)
    {
        await LeaseTermCardinality.ThrowIfOverlappingAsync(
            db,
            command.TenantId,
            command.UnitId,
            command.StartDate,
            command.EndDate,
            command.Status,
            exceptLeaseId: null,
            ct);

        var lease = new LeaseLite
        {
            Id = UuidV7.NewId(),
            TenantId = command.TenantId,
            UnitId = command.UnitId,
            StartDate = command.StartDate,
            EndDate = command.EndDate,
            Rent = new Money(command.Rent),
            DepositRequired = new Money(command.DepositRequired),
            Status = LeaseStatusConverter.FromDb(command.Status),
            LateFeeRentDueDayOverride = command.LateFeeRentDueDayOverride,
            LateFeeGraceDaysOverride = command.LateFeeGraceDaysOverride,
            LateFeeKindOverride = command.LateFeeKindOverride is null
                ? null
                : LateFeeKindConverter.FromDb(command.LateFeeKindOverride),
            LateFeeAmountOverride = command.LateFeeAmountOverride,
            LateFeeRateBpsOverride = command.LateFeeRateBpsOverride,
        };
        db.Set<LeaseLite>().Add(lease);
        await db.SaveChangesAsync(ct);
        return lease.Id;
    }
}

internal sealed class UpdateLeaseHandler(DbContext db) : ICommandHandler<UpdateLease, bool>
{
    public async Task<bool> Handle(UpdateLease command, CancellationToken ct)
    {
        var lease = await db.Set<LeaseLite>().FirstOrDefaultAsync(l => l.Id == command.Id, ct);
        if (lease is null)
        {
            return false;
        }

        await LeaseTermCardinality.ThrowIfOverlappingAsync(
            db,
            command.TenantId,
            command.UnitId,
            command.StartDate,
            command.EndDate,
            command.Status,
            command.Id,
            ct);

        lease.TenantId = command.TenantId;
        lease.UnitId = command.UnitId;
        lease.StartDate = command.StartDate;
        lease.EndDate = command.EndDate;
        lease.Rent = new Money(command.Rent);
        lease.DepositRequired = new Money(command.DepositRequired);
        lease.Status = LeaseStatusConverter.FromDb(command.Status);
        lease.LateFeeRentDueDayOverride = command.LateFeeRentDueDayOverride;
        lease.LateFeeGraceDaysOverride = command.LateFeeGraceDaysOverride;
        lease.LateFeeKindOverride = command.LateFeeKindOverride is null
            ? null
            : LateFeeKindConverter.FromDb(command.LateFeeKindOverride);
        lease.LateFeeAmountOverride = command.LateFeeAmountOverride;
        lease.LateFeeRateBpsOverride = command.LateFeeRateBpsOverride;
        await db.SaveChangesAsync(ct);
        return true;
    }
}

internal static class LeaseTermCardinality
{
    public static async Task ThrowIfOverlappingAsync(
        DbContext db,
        Guid tenantId,
        Guid unitId,
        DateOnly? startDate,
        DateOnly? endDate,
        string requestedStatus,
        Guid? exceptLeaseId,
        CancellationToken ct)
    {
        if (string.Equals(requestedStatus, "pending", StringComparison.OrdinalIgnoreCase))
        {
            return;
        }

        var overlappingLeases = db.Set<LeaseLite>().AsNoTracking()
            .Where(lease =>
                lease.Status != LeaseStatus.Pending
                && (!endDate.HasValue || lease.StartDate == null || lease.StartDate <= endDate.Value)
                && (!startDate.HasValue || lease.EndDate == null || lease.EndDate >= startDate.Value)
                && (!exceptLeaseId.HasValue || lease.Id != exceptLeaseId.Value));

        var tenantOverlaps = await overlappingLeases.AnyAsync(lease => lease.TenantId == tenantId, ct);
        if (!tenantOverlaps)
        {
            var unitOverlaps = await overlappingLeases.AnyAsync(lease => lease.UnitId == unitId, ct);
            if (!unitOverlaps)
            {
                return;
            }

            throw new ValidationException(
            [
                new ValidationFailure(
                    "unitId",
                    "A unit cannot have overlapping non-pending lease terms."),
            ]);
        }

        throw new ValidationException(
        [
            new ValidationFailure(
                "tenantId",
                "A tenant cannot have overlapping non-pending lease terms."),
        ]);
    }
}
