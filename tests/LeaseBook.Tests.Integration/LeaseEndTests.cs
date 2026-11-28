using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using LeaseBook.Modules.Directory.Domain;
using LeaseBook.Modules.Directory.Features.BankAccounts;
using LeaseBook.Modules.Directory.Features.Leases;
using LeaseBook.Modules.Directory.Features.Owners;
using LeaseBook.Modules.Directory.Features.Properties;
using LeaseBook.Modules.Directory.Features.Tenants;
using LeaseBook.Modules.Directory.Features.Units;
using LeaseBook.Modules.Operations.Domain;
using LeaseBook.Modules.Operations.Runs;
using LeaseBook.SharedKernel;
using LeaseBook.SharedKernel.Cqrs;
using LeaseBook.SharedKernel.Tenancy;
using LeaseBook.Tests.Common;
using LeaseBook.Tests.Integration.Fixtures;
using LeaseBook.Web.Auth;
using LeaseBook.Web.Onboarding;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Shouldly;

using OrgEntity = LeaseBook.Web.Persistence.Org;

namespace LeaseBook.Tests.Integration;

/// <summary>
/// Ending a lease (#784). A lease's term, not its lifecycle status, decides which dates it applies
/// to, so a lease saved as <c>ended</c> with no end date kept charging rent while it read as ended.
/// <c>CreateLease</c> and <c>UpdateLease</c> now refuse that combination, and ending a lease by its
/// end date stops the rent run exactly as the term says.
/// </summary>
[Collection(nameof(DatabaseCollection))]
public sealed class LeaseEndTests(PostgresFixture fixture)
{
    private const string Password = "Tarheel-Trust-2026!";

    // March 2026 has 31 days: a lease ending on the 15th is charged 15 of them,
    // 1550 × 15 / 31 = 750.00 exactly (ADR-017, both ends inclusive).
    private const decimal Rent = 1550m;
    private const decimal ProratedMarch = 750.00m;

    [Fact]
    public async Task Create_refuses_an_ended_lease_without_an_end_date()
    {
        var ct = TestContext.Current.CancellationToken;
        var setup = await SetupAsync(ct);
        var client = await LoggedInClientAsync(setup, ct);

        var body = LeaseBody(setup, status: "ended", endDate: null);
        body["startDate"] = "2028-01-01"; // clear of the setup lease's term

        var response = await client.PostAsJsonAsync("/api/directory/leases", body, ct);

        await ShouldRefuseEndDateAsync(response, ct);
    }

    [Fact]
    public async Task Update_refuses_an_ended_lease_without_an_end_date()
    {
        var ct = TestContext.Current.CancellationToken;
        var setup = await SetupAsync(ct);
        var client = await LoggedInClientAsync(setup, ct);

        var response = await client.PutAsJsonAsync(
            $"/api/directory/leases/{setup.LeaseId}",
            LeaseBody(setup, status: "ended", endDate: null),
            ct);

        await ShouldRefuseEndDateAsync(response, ct);
    }

    [Fact]
    public async Task Update_accepts_an_ended_lease_with_an_end_date()
    {
        var ct = TestContext.Current.CancellationToken;
        var setup = await SetupAsync(ct);
        var client = await LoggedInClientAsync(setup, ct);

        var response = await client.PutAsJsonAsync(
            $"/api/directory/leases/{setup.LeaseId}",
            LeaseBody(setup, status: "ended", endDate: "2026-03-15"),
            ct);

        response.StatusCode.ShouldBe(HttpStatusCode.NoContent);
    }

    [Fact]
    public async Task Update_still_accepts_an_open_ended_active_lease()
    {
        // Only an ended lease needs an end date: an active one may run with no end in sight.
        var ct = TestContext.Current.CancellationToken;
        var setup = await SetupAsync(ct);
        var client = await LoggedInClientAsync(setup, ct);

        var response = await client.PutAsJsonAsync(
            $"/api/directory/leases/{setup.LeaseId}",
            LeaseBody(setup, status: "active", endDate: null),
            ct);

        response.StatusCode.ShouldBe(HttpStatusCode.NoContent);
    }

    [Fact]
    public async Task Update_accepts_a_future_end_date_on_an_active_lease()
    {
        // Notice given: the term ends later and the status stays what the operator set.
        var ct = TestContext.Current.CancellationToken;
        var setup = await SetupAsync(ct);
        var client = await LoggedInClientAsync(setup, ct);

        var response = await client.PutAsJsonAsync(
            $"/api/directory/leases/{setup.LeaseId}",
            LeaseBody(setup, status: "active", endDate: "2099-06-30"),
            ct);

        response.StatusCode.ShouldBe(HttpStatusCode.NoContent);
    }

    [Fact]
    public async Task Ending_a_lease_mid_month_prorates_that_month_and_charges_nothing_after_it()
    {
        var ct = TestContext.Current.CancellationToken;
        var setup = await SetupAsync(ct);
        var client = await LoggedInClientAsync(setup, ct);

        // End the lease on 15 March 2026 through the route the Edit lease dialog uses.
        (await client.PutAsJsonAsync(
                $"/api/directory/leases/{setup.LeaseId}",
                LeaseBody(setup, status: "ended", endDate: "2026-03-15"),
                ct))
            .StatusCode.ShouldBe(HttpStatusCode.NoContent);

        RunPreview? march = null;
        RunPreview? april = null;
        RunResult? posted = null;
        await RunAsync(setup.OrgId, async engine =>
        {
            march = await engine.PreviewAsync(RunType.Rent, new RunPeriod(2026, 3), ct);
            posted = await engine.ConfirmAsync(
                RunType.Rent, new RunPeriod(2026, 3), march.Rows.Select(r => r.TargetId).ToList(),
                march.CapabilitiesVersion, acknowledgeCapabilityChange: false, ct);
            april = await engine.PreviewAsync(RunType.Rent, new RunPeriod(2026, 4), ct);
        }, ct);

        march.ShouldNotBeNull();
        var row = march!.Rows.ShouldHaveSingleItem();
        row.TargetId.ShouldBe(setup.LeaseId);
        row.Amount.ShouldBe(ProratedMarch);
        row.Detail.ShouldContainKey("prorated");

        posted.ShouldNotBeNull();
        posted!.Posted.ShouldBe(1);
        posted.Total.ShouldBe(ProratedMarch);

        // The term ended in March, so April has no row for this lease.
        april.ShouldNotBeNull();
        april!.Rows.ShouldNotContain(r => r.TargetId == setup.LeaseId);
    }

    [Fact]
    public async Task Import_refuses_a_past_lease_row_without_an_end_date_and_leaves_no_tenant()
    {
        // A source export marks a former tenant "Past" but leaves the lease end blank. Imported as
        // is, that lease would charge rent on every later run, so the row is refused with a reason
        // the operator can act on, before its tenant is created.
        var ct = TestContext.Current.CancellationToken;
        var setup = await SetupAsync(ct);
        var client = await LoggedInClientAsync(setup, ct);

        await Migration.OnboardingTestHelpers.PostImportAsync<ImportBatchResult>(client, "owners",
            new { csvContent = "Owner ID,Owner Name,Reserve\nO-9,Import Owner LLC,0\n", filename = "owners.csv" }, ct);
        await Migration.OnboardingTestHelpers.PostImportAsync<ImportBatchResult>(client, "properties",
            new { csvContent = "Property ID,Owner ID,Address\nP-9,O-9,9 Import St\n", filename = "properties.csv" }, ct);
        await Migration.OnboardingTestHelpers.PostImportAsync<ImportBatchResult>(client, "units",
            new
            {
                csvContent = "Unit ID,Property ID,Unit,Rent,Status\nUNIT-9,P-9,Unit 9,900.00,occupied\n" +
                             "UNIT-10,P-9,Unit 10,950.00,occupied\n" +
                             "UNIT-11,P-9,Unit 11,975.00,occupied\n",
                filename = "units.csv",
            }, ct);

        var result = await Migration.OnboardingTestHelpers.PostImportAsync<ImportBatchResult>(
            client, "tenants_leases",
            new
            {
                csvContent = "Tenant ID,Unit ID,Tenant Name,Lease Start,Lease End,Rent,Deposit,Status\n" +
                             "T-9,UNIT-9,Open Past Tenant,2024-01-01,,900.00,0.00,Past\n" +
                             "T-10,UNIT-10,Closed Past Tenant,2024-01-01,2025-12-31,950.00,0.00,Past\n" +
                             "T-11,UNIT-11,Open Current Tenant,2024-01-01,,975.00,0.00,Current\n",
                filename = "tenants.csv",
            }, ct);

        result.RowCount.ShouldBe(3);
        result.ErrorCount.ShouldBe(1, "only the past lease with no end date is refused");
        var error = result.Errors.ShouldHaveSingleItem();
        error.RowNumber.ShouldBe(1);
        error.Field.ShouldBe("end_date");
        error.Reason.ShouldBe(
            "A past or ended lease needs its lease end date. Add it to this row and import again.");

        var names = await TenantNamesAsync(setup.OrgId, ct);
        names.ShouldNotContain("Open Past Tenant", "a refused row must not leave its tenant behind");
        names.ShouldContain("Closed Past Tenant");
        names.ShouldContain("Open Current Tenant", "a current lease may still import with no end date");
    }

    // ── helpers ──────────────────────────────────────────────────────────────

    private async Task<List<string>> TenantNamesAsync(Guid orgId, CancellationToken ct)
    {
        var org = new OrgContext { OrgId = orgId };
        var actor = new ActorContext();
        await using var db = fixture.CreateContext(fixture.AppConnectionString, org, actor);
        var executor = new OrgScopedExecutor(db, org, actor);
        List<string> names = [];
        await executor.RunAsSystemAsync(orgId, "test-harness", async () =>
        {
            names = await db.Set<Tenant>().Select(t => t.DisplayName).ToListAsync(ct);
        }, ct);
        return names;
    }

    private static async Task ShouldRefuseEndDateAsync(HttpResponseMessage response, CancellationToken ct)
    {
        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest,
            "an ended lease with no end date still charges rent, so it must be refused");
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>(ct);
        problem.GetProperty("code").GetString().ShouldBe("validation_failed");
        problem.GetProperty("errors").TryGetProperty("EndDate", out _)
            .ShouldBeTrue("the refusal must name the end date field so the form can point at it");
    }

    private sealed record Setup(Guid OrgId, string Email, Guid TenantId, Guid UnitId, Guid LeaseId);

    private static Dictionary<string, object?> LeaseBody(Setup setup, string status, string? endDate) => new()
    {
        ["tenantId"] = setup.TenantId,
        ["unitId"] = setup.UnitId,
        ["startDate"] = "2025-01-01",
        ["endDate"] = endDate,
        ["rent"] = Rent,
        ["depositRequired"] = Rent,
        ["status"] = status,
    };

    private async Task<Setup> SetupAsync(CancellationToken ct)
    {
        var orgId = UuidV7.NewId();
        await using (var migratorDb = fixture.CreateContext(fixture.MigratorConnectionString))
        {
            migratorDb.Orgs.Add(new OrgEntity { Id = orgId, Name = $"Lease End Org {orgId:N}" });
            await migratorDb.SaveChangesAsync(ct);
        }

        var email = $"lease-end-{orgId:N}@example.com";
        await using (var scope = fixture.Api.Services.CreateAsyncScope())
        {
            var userManager = scope.ServiceProvider.GetRequiredService<UserManager<AppUser>>();
            var user = new AppUser
            {
                Id = UuidV7.NewId(),
                UserName = email,
                Email = email,
                EmailConfirmed = true,
                OrgId = orgId,
                DisplayName = "Lease End Tester",
            };
            (await userManager.CreateAsync(user, Password)).Succeeded.ShouldBeTrue();
            (await userManager.AddToRoleAsync(user, Roles.PMStaff)).Succeeded.ShouldBeTrue();
        }

        Guid tenantId = default, unitId = default, leaseId = default;
        await using (var scope = fixture.Api.Services.CreateAsyncScope())
        {
            var executor = scope.ServiceProvider.GetRequiredService<OrgScopedExecutor>();
            var sender = scope.ServiceProvider.GetRequiredService<ISender>();
            await executor.RunAsSystemAsync(orgId, "test-harness", async () =>
            {
                await sender.Send(new CreateBankAccount("Operating Trust", null, null, "trust"), ct);
                var ownerId = await sender.Send(new CreateOwner("End Owner", null, null, null, 800, 0m), ct);
                var propId = await sender.Send(new CreateProperty(ownerId, "1 End St", "Raleigh", "NC", null, null), ct);
                unitId = await sender.Send(new CreateUnit(propId, "#1", Rent, "available"), ct);
                tenantId = await sender.Send(new CreateTenant("End Tenant", null, null, "current"), ct);
                leaseId = await sender.Send(
                    new CreateLease(tenantId, unitId, new DateOnly(2025, 1, 1), new DateOnly(2027, 12, 31),
                        Rent, Rent, "active"), ct);
            }, ct);
        }

        return new Setup(orgId, email, tenantId, unitId, leaseId);
    }

    private async Task<HttpClient> LoggedInClientAsync(Setup setup, CancellationToken ct)
    {
        var client = fixture.Api.CreateClient();
        await client.PrimeCsrfAsync(ct);
        var login = await client.PostAsJsonAsync("/api/auth/login",
            new { email = setup.Email, password = Password }, ct);
        login.StatusCode.ShouldBe(HttpStatusCode.OK, "login must succeed before testing lease endpoints");
        await client.PrimeCsrfAsync(ct); // the XSRF token rotates on sign-in
        return client;
    }

    private async Task RunAsync(Guid orgId, Func<RunEngine, Task> work, CancellationToken ct)
    {
        await using var scope = fixture.Api.Services.CreateAsyncScope();
        var executor = scope.ServiceProvider.GetRequiredService<OrgScopedExecutor>();
        var engine = scope.ServiceProvider.GetRequiredService<RunEngine>();
        await executor.RunAsSystemAsync(orgId, "test-harness", () => work(engine), ct);
    }
}
