using LeaseBook.Modules.Accounting.Features.Ledgers;
using LeaseBook.Modules.Directory.Features.BankAccounts;
using LeaseBook.Modules.Directory.Features.Settings;
using LeaseBook.SharedKernel;
using LeaseBook.SharedKernel.Cqrs;
using LeaseBook.SharedKernel.Tenancy;
using LeaseBook.Tests.Common;
using LeaseBook.Tests.Integration.Fixtures;
using Microsoft.Extensions.DependencyInjection;
using Shouldly;

// Testcontainers pulls in BouncyCastle, whose root namespace `Org` shadows the entity type.
using OrgEntity = LeaseBook.Web.Persistence.Org;

namespace LeaseBook.Tests.Integration;

/// <summary>
/// WP-02: org settings (lazy get-or-create + round-trip), the bank-account → chart-of-accounts
/// provisioning seam (ADR-007 port + host adapter), and cross-org isolation.
/// Drives the real CQRS pipeline (<see cref="ISender"/>) through the host's DI inside an org transaction,
/// so validators, decorators and the cross-module adapter all run as in a real request.
/// </summary>
[Collection(nameof(DatabaseCollection))]
public sealed class SettingsTests(PostgresFixture fixture)
{
    [Fact]
    public async Task Org_settings_are_lazily_created_and_round_trip_through_an_update()
    {
        var ct = TestContext.Current.CancellationToken;
        var orgId = await NewOrgAsync(ct);

        // First read materializes the row with defaults.
        var created = await DispatchAsync(orgId, (s, c) => s.Query(new GetOrgSettings(), c), ct);
        created.AccountingBasis.ShouldBe("cash");
        created.MoneyNegativeDisplay.ShouldBe("minus");

        await DispatchAsync(orgId, (s, c) => s.Send(new UpdateOrgSettings(
            "accrual", "parens", "Tarheel Property Group", "1 Pack Sq", "Asheville", "NC", "28801", "828-555-0100", null), c), ct);

        var read = await DispatchAsync(orgId, (s, c) => s.Query(new GetOrgSettings(), c), ct);
        read.AccountingBasis.ShouldBe("accrual");
        read.MoneyNegativeDisplay.ShouldBe("parens");
        read.LegalName.ShouldBe("Tarheel Property Group");
        read.City.ShouldBe("Asheville");
    }

    [Fact]
    public async Task Creating_a_bank_account_provisions_the_accounting_account()
    {
        var ct = TestContext.Current.CancellationToken;
        var orgId = await NewOrgAsync(ct);

        var bank = await DispatchAsync(orgId, (s, c) =>
            s.Send(new CreateBankAccount("Operating Trust", "First Citizens", "4021", "trust"), c), ct);
        bank.Purpose.ShouldBe("trust");
        bank.IsActive.ShouldBeTrue();

        // The provisioning seam created the matching accounting account → it now appears (book 0).
        var balances = await DispatchAsync(orgId, (s, c) => s.Query(new GetBankBalances(), c), ct);
        balances.Rows.ShouldContain(r => r.BankAccountId == bank.Id && r.Book == 0m);

        // And the directory list returns it.
        var banks = await DispatchAsync(orgId, (s, c) => s.Query(new ListBankAccounts(), c), ct);
        banks.ShouldContain(b => b.Id == bank.Id && b.Name == "Operating Trust");
    }

    [Fact]
    public async Task Renaming_a_bank_account_renames_it_on_Banking()
    {
        // #568: Banking's tabs come from GetBankBalances, so a Settings rename must reach its rows.
        var ct = TestContext.Current.CancellationToken;
        var orgId = await NewOrgAsync(ct);

        var bank = await DispatchAsync(orgId, (s, c) =>
            s.Send(new CreateBankAccount("Operating Trust", "First Citizens", "4021", "trust"), c), ct);
        await DispatchAsync(orgId, (s, c) =>
            s.Send(new UpdateBankAccount(bank.Id, "Main Trust", "First Citizens", "4021"), c), ct);

        var balances = await DispatchAsync(orgId, (s, c) => s.Query(new GetBankBalances(), c), ct);
        balances.Rows.Single(r => r.BankAccountId == bank.Id).Name.ShouldBe("Main Trust");
    }

    [Fact]
    public async Task Banking_orders_its_accounts_by_their_current_names_ignoring_case()
    {
        // #568: Banking opens its first account, so the order follows the names Settings shows. The renames
        // reverse the provisioned names' order, and the lower-case one sorts by its letters, not its case.
        var ct = TestContext.Current.CancellationToken;
        var orgId = await NewOrgAsync(ct);
        var alpha = await DispatchAsync(orgId, (s, c) => s.Send(new CreateBankAccount("Alpha Trust", null, null, "trust"), c), ct);
        var beta = await DispatchAsync(orgId, (s, c) => s.Send(new CreateBankAccount("Beta Deposit", null, null, "deposit"), c), ct);
        var gamma = await DispatchAsync(orgId, (s, c) => s.Send(new CreateBankAccount("Gamma Operating", null, null, "operating"), c), ct);
        var delta = await DispatchAsync(orgId, (s, c) => s.Send(new CreateBankAccount("Delta Trust", null, null, "trust"), c), ct);
        var epsilon = await DispatchAsync(orgId, (s, c) => s.Send(new CreateBankAccount("Epsilon Trust", null, null, "trust"), c), ct);

        // Five accounts, so an unsorted read matches the expected order only by rare chance.
        await DispatchAsync(orgId, (s, c) => s.Send(new UpdateBankAccount(alpha.Id, "Zulu Trust", null, null), c), ct);
        await DispatchAsync(orgId, (s, c) => s.Send(new UpdateBankAccount(beta.Id, "mid Deposit", null, null), c), ct);
        await DispatchAsync(orgId, (s, c) => s.Send(new UpdateBankAccount(gamma.Id, "Aaron Operating", null, null), c), ct);
        await DispatchAsync(orgId, (s, c) => s.Send(new UpdateBankAccount(delta.Id, "Yankee Trust", null, null), c), ct);
        await DispatchAsync(orgId, (s, c) => s.Send(new UpdateBankAccount(epsilon.Id, "Bravo Trust", null, null), c), ct);

        var balances = await DispatchAsync(orgId, (s, c) => s.Query(new GetBankBalances(), c), ct);
        balances.Rows.Select(r => r.Name)
            .ShouldBe(["Aaron Operating", "Bravo Trust", "mid Deposit", "Yankee Trust", "Zulu Trust"]);
    }

    [Fact]
    public async Task Settings_and_banks_are_isolated_across_orgs()
    {
        var ct = TestContext.Current.CancellationToken;
        var orgA = await NewOrgAsync(ct);
        var orgB = await NewOrgAsync(ct);

        await DispatchAsync(orgA, (s, c) => s.Send(new CreateBankAccount("A Trust", null, null, "trust"), c), ct);
        await DispatchAsync(orgA, (s, c) => s.Send(new UpdateOrgSettings(
            "accrual", "minus", null, null, null, null, null, null, null), c), ct);

        // Org B sees none of A's banks and gets its own default settings.
        var bBanks = await DispatchAsync(orgB, (s, c) => s.Query(new ListBankAccounts(), c), ct);
        bBanks.ShouldBeEmpty();
        var bSettings = await DispatchAsync(orgB, (s, c) => s.Query(new GetOrgSettings(), c), ct);
        bSettings.AccountingBasis.ShouldBe("cash");
    }

    [Fact]
    public async Task UpdateOrgSettings_preserves_AccountingBasis_when_null()
    {
        // Arrange: set basis to "accrual" (non-default).
        var ct = TestContext.Current.CancellationToken;
        var orgId = await NewOrgAsync(ct);

        await DispatchAsync(orgId, (s, c) => s.Send(new UpdateOrgSettings(
            "accrual", "parens", null, null, null, null, null, null, null), c), ct);

        // Act: call UpdateOrgSettings with AccountingBasis=null and a late-fee field set.
        // The "null = keep current" contract must leave AccountingBasis unchanged.
        await DispatchAsync(orgId, (s, c) => s.Send(new UpdateOrgSettings(
            AccountingBasis: null,
            MoneyNegativeDisplay: null,
            LegalName: null, Address: null, City: null, State: null, Zip: null, Phone: null, LogoBlobRef: null,
            LateFeeGraceDays: 5), c), ct);

        // Assert: AccountingBasis is still "accrual", not reset to the default "cash".
        var settings = await DispatchAsync(orgId, (s, c) => s.Query(new GetOrgSettings(), c), ct);
        settings.AccountingBasis.ShouldBe("accrual",
            "AccountingBasis must be preserved when UpdateOrgSettings is called with null AccountingBasis");
        // MoneyNegativeDisplay was last set to "parens" and should also be preserved.
        settings.MoneyNegativeDisplay.ShouldBe("parens",
            "MoneyNegativeDisplay must be preserved when UpdateOrgSettings is called with null MoneyNegativeDisplay");
    }

    private async Task<Guid> NewOrgAsync(CancellationToken ct)
    {
        var orgId = UuidV7.NewId();
        await using var migratorDb = fixture.CreateContext(fixture.MigratorConnectionString);
        migratorDb.Orgs.Add(new OrgEntity { Id = orgId, Name = $"Settings Org {orgId:N}" });
        await migratorDb.SaveChangesAsync(ct);
        return orgId;
    }

    private async Task WithOrgScopeAsync(Guid orgId, Func<IServiceProvider, Task> work, CancellationToken ct)
    {
        await using var scope = fixture.Api.Services.CreateAsyncScope();
        var executor = scope.ServiceProvider.GetRequiredService<OrgScopedExecutor>();
        await executor.RunAsSystemAsync(orgId, "test-harness", () => work(scope.ServiceProvider), ct);
    }

    private async Task<T> DispatchAsync<T>(Guid orgId, Func<ISender, CancellationToken, Task<T>> work, CancellationToken ct)
    {
        T result = default!;
        await WithOrgScopeAsync(orgId, async sp => result = await work(sp.GetRequiredService<ISender>(), ct), ct);
        return result;
    }
}
