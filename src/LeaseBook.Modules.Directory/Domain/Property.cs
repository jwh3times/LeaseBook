using LeaseBook.SharedKernel;

namespace LeaseBook.Modules.Directory.Domain;

/// <summary>
/// A managed property belonging to one <see cref="Owner"/> (§C.1). The journal's <c>property_id</c>
/// dimension FKs here (P38). It carries no management-fee rate: fees are assessed at the owner's
/// default rate on the owner's whole equity (ADR-018), so a per-property override waits for per-property
/// equity decomposition (#310) rather than being stored and ignored (#785).
/// </summary>
public sealed class Property : IOrgScoped, ISystemFlagged
{
    public Guid Id { get; set; }

    public Guid OrgId { get; set; }

    /// <summary>FK → owners(id). Required: a property always has an owner.</summary>
    public Guid OwnerId { get; set; }

    public required string Address { get; set; }

    public string? City { get; set; }

    public string? State { get; set; }

    public string? Zip { get; set; }

    public bool IsSystem { get; set; }

    public DateTime CreatedAt { get; set; }
}
