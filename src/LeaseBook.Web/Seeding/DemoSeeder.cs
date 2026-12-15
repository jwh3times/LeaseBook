using System.Reflection;
using System.Text.Json;
using LeaseBook.Modules.Accounting.Contracts;
using LeaseBook.SharedKernel;
using LeaseBook.SharedKernel.Tenancy;
using LeaseBook.Web.Auth;
using LeaseBook.Web.Persistence;
using LeaseBook.Web.Tenancy;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace LeaseBook.Web.Seeding;

/// <summary>
/// Provisions the demo org ("Tarheel Property Group") and its admin from the embedded golden dataset.
/// Development and hosted provisioning share the synthetic data replay. Each checks its own
/// administrator under the demo organization before using the books.
/// </summary>
public static class DemoSeeder
{
    /// <summary>Stable id so re-runs upsert rather than duplicate.</summary>
    public static readonly Guid DemoOrgId = new("01923000-0000-7000-8000-0000000d3110");

    public const string AdminEmail = "renee.calloway@tarheelpg.test";

    /// <summary>DEV ONLY documented seed password — real environments provision via the accounts create-admin CLI.</summary>
    public const string AdminPassword = "Tarheel-Trust-2026!";

    private const string ProvisionAuditEntityType = "org-provisioned";
    private const string HostedProcess = "provision-demo";

    public static async Task SeedAsync(IServiceProvider services, CancellationToken ct = default)
    {
        // Refuse to provision the well-known demo admin credential in Production (account-takeover risk).
        SeederGuard.RequireNonProduction(services);

        var data = LoadDataset();

        await using var scope = services.CreateAsyncScope();
        var sp = scope.ServiceProvider;

        // Roles must exist before the admin is assigned one (idempotent).
        await RoleSeeder.EnsureRolesAsync(sp, ct);

        // Step 1 (global-class): the org itself — it has no org_id, so no context is needed.
        await EnsureOrgAsync(sp.GetRequiredService<AppDbContext>(), data.Pm.Company, ct);

        var executor = sp.GetRequiredService<OrgScopedExecutor>();
        await executor.RunAsSystemAsync(DemoOrgId, "seed:demo", async () =>
        {
            // An operator can point a Development process at the wrong database.
            var db = sp.GetRequiredService<AppDbContext>();
            if (await db.AuditEvents.AnyAsync(e => e.ActorProcess == HostedProcess && e.EntityType == ProvisionAuditEntityType, ct))
            {
                throw new InvalidOperationException("Refusing development credentials on the hosted demo.");
            }

            await EnsureAdminAsync(sp.GetRequiredService<UserManager<AppUser>>(), data.Pm.User.Name, ct);
            await SeedRecordsAsync(sp, data, ct);
        }, ct);
    }

    internal static async Task ProvisionHostedAsync(IServiceProvider sp, string email, string password, CancellationToken ct)
    {
        var db = sp.GetRequiredService<AppDbContext>();
        var executor = sp.GetRequiredService<OrgScopedExecutor>();
        await executor.RunAsSystemAsync(DemoOrgId, HostedProcess, async () =>
        {
            var data = LoadDataset();
            var users = sp.GetRequiredService<UserManager<AppUser>>();
            if (!await db.Orgs.AnyAsync(ct))
            {
                await RoleSeeder.EnsureRolesAsync(sp, ct);
                await sp.GetRequiredService<AccountAdministration>().CreateInScopeAsync(
                    DemoOrgId, data.Pm.Company, email, data.Pm.User.Name, password, ct);
                await SeedRecordsAsync(sp, data, ct);
            }
            else
            {
                // A retry verifies the original installation. Never adopt a development fixture,
                // reset credentials or replay missing records into a populated tenant.
                var admin = await FindDemoUserAsync(users, email, ct);
                if (await db.Orgs.AnyAsync(o => o.Id != DemoOrgId, ct)
                    || admin is null
                    || !await db.AuditEvents.AnyAsync(e => e.ActorProcess == HostedProcess && e.EntityId == admin.Id
                        && e.EntityType == "account-security" && e.Action == "admin-created", ct)
                    || !await users.IsInRoleAsync(admin, Roles.PMAdmin)
                    || !await users.CheckPasswordAsync(admin, password))
                {
                    throw new InvalidOperationException("The existing installation does not match the hosted demo.");
                }
            }

            var violations = await sp.GetRequiredService<IInvariantChecks>().CheckCoreAsync(ct);
            if (violations.Count != 0)
            {
                throw new InvalidOperationException("Demo invariant checks failed.");
            }
        }, ct);
    }

    private static async Task SeedRecordsAsync(IServiceProvider sp, DemoOrgSeed data, CancellationToken ct)
    {
        var db = sp.GetRequiredService<AppDbContext>();
        var alreadyProvisioned = await db.AuditEvents
            .AnyAsync(e => e.EntityType == ProvisionAuditEntityType, ct);
        if (!alreadyProvisioned)
        {
            db.AuditEvents.Add(new AuditEvent
            {
                Id = UuidV7.NewId(),
                EntityType = ProvisionAuditEntityType,
                EntityId = DemoOrgId,
                Action = "seed",
                After = JsonSerializer.Serialize(new { data.Pm.Company, data.Pm.City }),
                OccurredAt = DateTime.UtcNow,
            });
            await db.SaveChangesAsync(ct);
        }

        // Directory rows first (FK targets for the journal dimensions), then the chart of accounts +
        // replayed journal, then the bank clearance state over it (P72). All idempotent; each skips
        // cleanly on re-seed.
        await DemoDirectorySeed.SeedAsync(db, ct);
        await DemoJournalSeed.SeedAsync(sp, db, ct);
        await DemoBankClearingSeed.SeedAsync(db, ct);
    }

    private static async Task EnsureOrgAsync(AppDbContext db, string company, CancellationToken ct)
    {
        if (await db.Orgs.AnyAsync(o => o.Id == DemoOrgId, ct))
        {
            return;
        }

        db.Orgs.Add(new Org { Id = DemoOrgId, Name = company });
        await db.SaveChangesAsync(ct);
    }

    private static Task<AppUser?> FindDemoUserAsync(UserManager<AppUser> users, string email, CancellationToken ct)
    {
        var normalized = users.NormalizeEmail(email);
        return users.Users.SingleOrDefaultAsync(u => u.OrgId == DemoOrgId && u.NormalizedEmail == normalized, ct);
    }

    private static async Task EnsureAdminAsync(UserManager<AppUser> userManager, string displayName, CancellationToken ct)
    {
        if (await FindDemoUserAsync(userManager, AdminEmail, ct) is not null)
        {
            return;
        }

        var admin = new AppUser
        {
            Id = UuidV7.NewId(),
            UserName = AdminEmail,
            Email = AdminEmail,
            EmailConfirmed = true,
            OrgId = DemoOrgId,
            DisplayName = displayName,
        };

        var created = await userManager.CreateAsync(admin, AdminPassword);
        if (!created.Succeeded)
        {
            throw new InvalidOperationException(
                "Failed to seed the demo admin: " + string.Join("; ", created.Errors.Select(e => e.Description)));
        }

        await userManager.AddToRoleAsync(admin, Roles.PMAdmin);
    }

    private static DemoOrgSeed LoadDataset()
    {
        var assembly = Assembly.GetExecutingAssembly();
        var resourceName = assembly.GetManifestResourceNames()
            .Single(n => n.EndsWith("demo-org.json", StringComparison.Ordinal));

        using var stream = assembly.GetManifestResourceStream(resourceName)!;
        return JsonSerializer.Deserialize<DemoOrgSeed>(stream,
            new JsonSerializerOptions(JsonSerializerDefaults.Web))!;
    }

    // Only the fields M0 consumes are modeled; the rest of the dataset seeds in later milestones.
    private sealed record DemoOrgSeed(PmInfo Pm);

    private sealed record PmInfo(string Company, string City, PmUser User);

    private sealed record PmUser(string Name, string Role, string Initials);
}
