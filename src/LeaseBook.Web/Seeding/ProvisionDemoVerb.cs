using LeaseBook.Web.Auth;
using LeaseBook.Web.Cli;
using LeaseBook.Web.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Npgsql;

namespace LeaseBook.Web.Seeding;

/// <summary>Operator-only bootstrap for the dedicated hosted demo. Never selects a fixture password.</summary>
internal sealed class ProvisionDemoVerb : ICliVerb
{
    public string Name => "provision-demo";

    public bool TryCreateInvocation(string[] args, out CliInvocation invocation, out string error)
    {
        invocation = null!;
        error = "Usage: provision-demo --email <admin email> (generated password on standard input)";
        if (args.Length != 3 || args[1] != "--email") return false;

        invocation = new CliInvocation(Name, (services, ct) => RunAsync(services, args[2], ct));
        return true;
    }

    private static async Task<int> RunAsync(IServiceProvider services, string email, CancellationToken ct)
    {
        try
        {
            if (!services.GetRequiredService<IHostEnvironment>().IsProduction()
                || !services.GetRequiredService<IOptions<AuthOptions>>().Value.EnforceAdminMfa
                || !Console.IsInputRedirected)
            {
                throw new InvalidOperationException();
            }

            var password = await Console.In.ReadLineAsync(ct);
            // Above the length of every documented fixture password. Identity also applies its policy.
            if (password is not { Length: >= 24 and <= 1024 }
                || !new LoginRequestValidator().Validate(new LoginRequest(email, password)).IsValid)
            {
                throw new InvalidOperationException();
            }

            await using var scope = services.CreateAsyncScope();
            var sp = scope.ServiceProvider;
            await ConfirmTargetAsync(sp, ct);
            await DemoSeeder.ProvisionHostedAsync(sp, email, password, ct);
            Console.WriteLine("Hosted demo verified. Enroll administrator MFA at first sign-in.");
            return CliExitCodes.Success;
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            // Provider and Identity exceptions can include connection or account details.
            Console.Error.WriteLine("Demo provisioning failed. Check Production, MFA, target, credentials and invariants.");
            return CliExitCodes.Failure;
        }
    }

    private static async Task ConfirmTargetAsync(IServiceProvider sp, CancellationToken ct)
    {
        var config = sp.GetRequiredService<IConfiguration>();
        var connection = new NpgsqlConnectionStringBuilder(config.GetConnectionString("Default"));
        // Session poolers share the hostname across projects and route by the complete login.
        if (connection.SslMode != SslMode.VerifyFull || connection.Database != "postgres"
            || string.IsNullOrWhiteSpace(connection.Host) || $"{connection.Host}:{connection.Port}" != config["HostedDemo:ExpectedEndpoint"]
            || string.IsNullOrWhiteSpace(connection.Username) || connection.Username != config["HostedDemo:ExpectedUser"])
        {
            throw new InvalidOperationException();
        }

        var db = sp.GetRequiredService<AppDbContext>();
        var role = await db.Database.SqlQuery<string>($"""SELECT current_user::text AS "Value" """).SingleAsync(ct);
        if (role != "leasebook_app") throw new InvalidOperationException();
    }
}
