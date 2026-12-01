namespace LeaseBook.Modules.Accounting.Contracts;

/// <summary>
/// Consumer-owned read port (ADR-007) for each bank account's display name. Directory owns the name: a
/// Settings rename changes only Directory's record, and the chart of accounts keeps the name it was
/// provisioned with (#568). A read that shows a bank by name asks Directory through this port rather than
/// reading the accounting account's copy. The <b>host</b> adapter delegates to a Directory query via
/// <c>ISender</c> on the ambient org transaction, so an id the caller's org cannot see is absent from the
/// map rather than an error.
/// </summary>
public interface IBankAccountNames
{
    Task<IReadOnlyDictionary<Guid, string>> GetAsync(IReadOnlyCollection<Guid> bankAccountIds, CancellationToken ct);
}
