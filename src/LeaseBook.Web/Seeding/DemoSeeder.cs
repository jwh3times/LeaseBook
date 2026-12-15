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
/// Idempotent — safe to re-run. Structured as ordered steps so later milestones extend it without
/// reshaping: a global step (org), an identity step (admin), then org-scoped steps run through
/// <see cref="OrgScopedExecutor"/>. Hosted provisioning shares only the synthetic data replay.
/// </summary>
public static class DemoSeeder
{
    /// <summary>Stable id so re-runs upsert rather than duplicate.</summary>
    public static readonly Guid DemoOrgId = new("01923000-0000-7000-8000-0000000d3110");

    public const string AdminEmail = "renee.calloway@tarheelpg.test";

    /// <summary>DEV ONLY documented seed password — real environments provision via the accounts create-admin CLI.</summary>
    public const string AdminPassword = "Tarheel-Trust-2026!";

    private const string ProvisionAuditEntityType = "org-provisioned";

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

        // Step 2 (identity-class): the admin, bound to the org. MFA is left unenrolled: admin MFA is
        // enforced only where Auth:EnforceAdminMfa is on (Production, where this seeder refuses to
        // run), and enrolling is optional here, from Account security. Identity tables carry no RLS,
        // so again no organization context.
        await EnsureAdminAsync(sp.GetRequiredService<UserManager<AppUser>>(), data.Pm.User.Name, ct);

        // Step 3 (org-scoped): runs inside the OrgScopedExecutor unit of work — app.org_id is set,
        // so the write passes RLS WITH CHECK. Records a single provisioning event in the audit log,
        // materialises the directory (M2), then replays the demo journal (§C.8). The directory step runs
        // BEFORE the journal so every journal-dimension FK (P38 / ADR-008) has a target when it posts.
        var executor = sp.GetRequiredService<OrgScopedExecutor>();
        await executor.RunAsSystemAsync(DemoOrgId, "seed:demo", () => SeedRecordsAsync(sp, data, ct), ct);
    }

    internal static async Task ProvisionHostedAsync(IServiceProvider sp, string email, string password, CancellationToken ct)
    {
        const string process = "provision-demo";
        var db = sp.GetRequiredService<AppDbContext>();
        var executor = sp.GetRequiredService<OrgScopedExecutor>();
        await executor.RunAsSystemAsync(DemoOrgId, process, async () =>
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
                var admin = await users.FindByEmailAsync(email);
                if (await db.Orgs.AnyAsync(o => o.Id != DemoOrgId, ct)
                    || admin?.OrgId != DemoOrgId
                    || !await db.AuditEvents.AnyAsync(e => e.ActorProcess == process && e.EntityId == admin.Id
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

    private static async Task EnsureAdminAsync(UserManager<AppUser> userManager, string displayName, CancellationToken ct)
    {
        if (await userManager.FindByEmailAsync(AdminEmail) is not null)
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
