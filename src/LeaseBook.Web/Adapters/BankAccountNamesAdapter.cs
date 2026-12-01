using LeaseBook.Modules.Accounting.Contracts;
using LeaseBook.Modules.Directory.Features.BankAccounts;
using LeaseBook.SharedKernel.Cqrs;

namespace LeaseBook.Web.Adapters;

/// <summary>
/// Host adapter (ADR-007) for Accounting's <see cref="IBankAccountNames"/> port. Delegates to the
/// Directory <see cref="GetBankAccountNames"/> query via <see cref="ISender"/> on the request's ambient
/// org transaction (#568).
/// </summary>
internal sealed class BankAccountNamesAdapter(ISender sender) : IBankAccountNames
{
    public Task<IReadOnlyDictionary<Guid, string>> GetAsync(
        IReadOnlyCollection<Guid> bankAccountIds, CancellationToken ct) =>
        sender.Query(new GetBankAccountNames(bankAccountIds), ct);
}
