using LeaseBook.Modules.Accounting.Contracts;
using LeaseBook.SharedKernel.Cqrs;
using Microsoft.EntityFrameworkCore;

namespace LeaseBook.Modules.Accounting.Features.Ledgers;

/// <summary>
/// Bank book balances — every bank account's book = its cash+both line balance (§C.6). Each row's name is
/// Directory's, read through <see cref="IBankAccountNames"/>, because a Settings rename does not touch the
/// accounting account's provisioned name (#568).
/// </summary>
public sealed record GetBankBalances : IQuery<BankBalancesResponse>;

public sealed record BankBalancesResponse(IReadOnlyList<BankBalanceRow> Rows);

public sealed record BankBalanceRow(
    Guid BankAccountId,
    string Name,
    decimal Book,
    decimal Cleared,
    decimal Uncleared,
    int UnclearedCount,
    bool IsTrust);

internal sealed class GetBankBalancesHandler(DbContext db, IBankAccountNames bankNames)
    : IQueryHandler<GetBankBalances, BankBalancesResponse>
{
    public async Task<BankBalancesResponse> Handle(GetBankBalances query, CancellationToken ct)
    {
        // Raw SQL on the ambient scoped connection so RLS scopes it (M-E11). Book is DR-positive (a
        // bank is an asset). cleared = book restricted to cleared/reconciled lines (M4 / bank_line_status,
        // LEFT JOIN so absence ≡ uncleared); uncleared = book − cleared, computed below.
        // Column aliases are snake_case: SqlQuery<unmapped> maps properties to columns through the
        // snake_case naming convention (BankAccountId → bank_account_id).
        var rows = await db.Database.SqlQuery<BankBalanceSqlRow>(
            $"""
            SELECT a.bank_account_id,
                   a.name,
                   a.class = 'trust_bank' AS is_trust,
                   COALESCE(SUM(COALESCE(jl.debit, 0) - COALESCE(jl.credit, 0))
                            FILTER (WHERE jl.basis IN ('cash', 'both')), 0) AS book,
                   COALESCE(SUM(COALESCE(jl.debit, 0) - COALESCE(jl.credit, 0))
                            FILTER (WHERE jl.basis IN ('cash', 'both')
                                    AND COALESCE(s.status, 'uncleared') IN ('cleared', 'reconciled')), 0) AS cleared,
                   COUNT(jl.id) FILTER (WHERE jl.basis IN ('cash', 'both')
                                        AND COALESCE(s.status, 'uncleared') = 'uncleared')::int AS uncleared_count
            FROM accounts a
            LEFT JOIN journal_lines jl ON jl.account_id = a.id
            LEFT JOIN bank_line_status s ON s.journal_line_id = jl.id
            WHERE a.class IN ('trust_bank', 'pm_operating_bank')
            GROUP BY a.bank_account_id, a.name, a.class
            """).ToListAsync(ct);

        // Directory owns the name. The accounting account's copy is only a fallback for a bank with no
        // Directory row, so a balance is never dropped for want of a name. The rows sort by that name in C#,
        // ignoring case: the host runs with InvariantGlobalization, so there is no culture collation to use,
        // and an accented first letter sorts after Z.
        var names = await bankNames.GetAsync(rows.Select(r => r.BankAccountId).ToArray(), ct);
        var mapped = rows
            .Select(r => new BankBalanceRow(
                r.BankAccountId,
                names.GetValueOrDefault(r.BankAccountId) ?? r.Name,
                r.Book,
                r.Cleared,
                r.Book - r.Cleared,
                r.UnclearedCount,
                r.IsTrust))
            .OrderBy(r => r.Name, StringComparer.OrdinalIgnoreCase)
            .ThenBy(r => r.Name, StringComparer.Ordinal)
            .ThenBy(r => r.BankAccountId)
            .ToList();

        return new BankBalancesResponse(mapped);
    }

    private sealed record BankBalanceSqlRow(
        Guid BankAccountId,
        string Name,
        bool IsTrust,
        decimal Book,
        decimal Cleared,
        int UnclearedCount);
}
