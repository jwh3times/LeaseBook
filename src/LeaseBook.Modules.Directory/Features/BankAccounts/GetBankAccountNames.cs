using LeaseBook.Modules.Directory.Domain;
using LeaseBook.SharedKernel.Cqrs;
using Microsoft.EntityFrameworkCore;

namespace LeaseBook.Modules.Directory.Features.BankAccounts;

/// <summary>
/// Each named bank account's display name, as a map (ADR-007 batch shape). The host's
/// <c>IBankAccountNames</c> adapter dispatches it so that Accounting's bank reads show the name a Settings
/// rename set, not the one the chart of accounts was provisioned with (#568). An id the org cannot see is
/// absent from the map. Inactive accounts are included: an inactive bank still has a balance to show.
/// </summary>
public sealed record GetBankAccountNames(IReadOnlyCollection<Guid> BankAccountIds)
    : IQuery<IReadOnlyDictionary<Guid, string>>;

internal sealed class GetBankAccountNamesHandler(DbContext db)
    : IQueryHandler<GetBankAccountNames, IReadOnlyDictionary<Guid, string>>
{
    public async Task<IReadOnlyDictionary<Guid, string>> Handle(GetBankAccountNames query, CancellationToken ct)
    {
        var ids = query.BankAccountIds.Distinct().ToArray();
        return await db.Set<BankAccount>().AsNoTracking()
            .Where(b => ids.Contains(b.Id))
            .ToDictionaryAsync(b => b.Id, b => b.Name, ct);
    }
}
