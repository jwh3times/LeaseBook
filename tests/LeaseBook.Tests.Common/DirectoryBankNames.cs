using LeaseBook.Modules.Accounting.Contracts;
using Microsoft.EntityFrameworkCore;
using DirectoryBankAccount = LeaseBook.Modules.Directory.Domain.BankAccount;

namespace LeaseBook.Tests.Common;

/// <summary>
/// The stand-in a module harness gives Accounting's <see cref="IBankAccountNames"/> port in place of the
/// host adapter, which dispatches a Directory query a module harness does not register. It reads the same
/// rows through the scope's own context, on its org transaction, so the name a bank read shows is the one
/// the harness seeded.
/// </summary>
public sealed class DirectoryBankNames(DbContext db) : IBankAccountNames
{
    public async Task<IReadOnlyDictionary<Guid, string>> GetAsync(
        IReadOnlyCollection<Guid> bankAccountIds, CancellationToken ct) =>
        await db.Set<DirectoryBankAccount>().AsNoTracking()
            .Where(b => bankAccountIds.Contains(b.Id))
            .ToDictionaryAsync(b => b.Id, b => b.Name, ct);
}
