using FluentValidation;
using LeaseBook.SharedKernel.Endpoints;
using LeaseBook.Web.Persistence;
using LeaseBook.Web.Portal;
using LeaseBook.Web.Security;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Identity;

namespace LeaseBook.Web.Auth;

/// <summary>
/// Registers ASP.NET Core Identity (P12): EF stores on <see cref="AppDbContext"/>, the SPA cookie,
/// antiforgery (cookie-to-header), deny-by-default authorization, and the org-claim factory.
/// </summary>
public static class AuthServiceCollectionExtensions
{
    public static IServiceCollection AddLeaseBookIdentity(
        this IServiceCollection services, IWebHostEnvironment environment)
    {
        // http://localhost is plain HTTP in dev; every other environment terminates TLS at the edge.
        // CookieSecurity owns that decision for every cookie this application sets, and
        // CookieSecurity.UseLeaseBookCookiePolicy applies the same policy at the pipeline level.
        var securePolicy = CookieSecurity.PolicyFor(environment);

        services
            .AddIdentity<AppUser, IdentityRole<Guid>>(options =>
            {
                options.User.RequireUniqueEmail = true;
                // Operator accounts, not consumer signups — a stronger password floor is appropriate.
                options.Password.RequiredLength = 12;
                options.Password.RequireDigit = true;
                options.Password.RequireLowercase = true;
                options.Password.RequireUppercase = true;
                options.Password.RequireNonAlphanumeric = true;
                options.Lockout.AllowedForNewUsers = true;
                options.Lockout.MaxFailedAccessAttempts = 5;
                options.Lockout.DefaultLockoutTimeSpan = TimeSpan.FromMinutes(15);
                // Users are provisioned (WP-09 seeder); there is no self-signup confirmation flow.
                options.SignIn.RequireConfirmedAccount = false;
            })
            .AddEntityFrameworkStores<AppDbContext>()
            .AddDefaultTokenProviders();

        // Sign-in mints the org_id claim the tenancy middleware consumes.
        services.AddScoped<IUserClaimsPrincipalFactory<AppUser>, AppUserClaimsPrincipalFactory>();

        // Singleton: the decoy hash is minted once per process and reused, so the cost lands on the
        // Web host's startup (see HostProcessLifecycle.PrepareWebHostAsync) rather than on the
        // request that needs the timing to match. Registered unconditionally because the graph is
        // shared across process modes; only the warm-up is mode-gated.
        services.AddSingleton<PasswordTimingEqualizer>();

        // Auth request validators (P23) — executed by the ValidationEndpointFilter.
        services.AddScoped<AccountSecurityAudit>();
        services.AddScoped<AccountAdministration>();
        services.AddScoped<ResidentAccessService>();
        services.AddScoped<PortalEnrollmentService>();
        services.AddScoped<IValidator<InvitePortalUser>, InvitePortalUserValidator>();
        services.AddSingleton<PortalInvitationProof>();
        services.AddSingleton<IPortalInvitationDelivery, LocalPortalInvitationDelivery>();
        services.AddScoped<PortalInvitationDispatcher>();
        services.AddScoped<CurrentResident>();
        services.AddScoped<OwnerAccessService>();
        services.AddScoped<CurrentOwner>();
        services.AddScoped<OwnerPortalReader>();
        services.AddScoped<IAuthorizationHandler, OwnerAuthorizationHandler>();
        services.AddScoped<IAuthorizationHandler, ResidentAuthorizationHandler>();
        services.Configure<SecurityStampValidatorOptions>(options => options.ValidationInterval = TimeSpan.Zero);
        services.AddScoped<IValidator<RecoveryLoginRequest>, RecoveryLoginRequestValidator>();
        services.AddScoped<IValidator<ChangePasswordRequest>, ChangePasswordRequestValidator>();
        services.AddScoped<IValidator<LoginRequest>, LoginRequestValidator>();
        services.AddScoped<IValidator<MfaRequest>, MfaRequestValidator>();
        services.AddScoped<IValidator<ConfirmMfaRequest>, ConfirmMfaRequestValidator>();

        services.ConfigureApplicationCookie(options =>
        {
            options.Cookie.Name = "LeaseBook.Auth";
            options.Cookie.HttpOnly = true;
            options.Cookie.SameSite = SameSiteMode.Lax;
            options.Cookie.SecurePolicy = securePolicy;
            options.SlidingExpiration = true;
            options.ExpireTimeSpan = TimeSpan.FromHours(8);
            // ExpireTimeSpan bounds idleness only — sliding renewal means an active session never
            // reaches it. SessionLifetime adds the ceiling measured from sign-in, and owns
            // OnValidatePrincipal for both that check and the security-stamp check it delegates to.
            options.Events.OnSigningIn = SessionLifetime.StampDeadlineAsync;
            options.Events.OnValidatePrincipal = SessionLifetime.ValidateAsync;
            // SPA over /api expects status codes, not redirects to a login page.
            options.Events.OnRedirectToLogin = ApiAwareProblem(
                StatusCodes.Status401Unauthorized, code: "not_authenticated", detail: "Not authenticated.");
            // Deliberately still a bare status: AuthorizationMatrixTests asserts a role denial is
            // *not* problem+json, which is what pins the MFA result handler's problem response to
            // MFA alone. Do not "finish the job" here without moving that test's meaning first.
            options.Events.OnRedirectToAccessDenied = ApiAwareStatus(StatusCodes.Status403Forbidden);
        });

        // The handler's own expiry arithmetic and SessionLifetime's ceiling must read one clock;
        // otherwise a test that moves time sees only half the session age, and a host given a
        // non-system TimeProvider would apply the two bounds against different notions of now.
        // ConfigureApplicationCookie's callback has no access to DI, so the binding is made here.
        services.AddOptions<CookieAuthenticationOptions>(IdentityConstants.ApplicationScheme)
            .Configure<TimeProvider>((options, clock) => options.TimeProvider = clock);

        services.ConfigureApplicationCookie(BindTicketToHost);
        services.Configure<CookieAuthenticationOptions>(IdentityConstants.TwoFactorUserIdScheme, BindTicketToHost);

        services.AddAntiforgery(options =>
        {
            options.HeaderName = "X-XSRF-TOKEN";
            options.Cookie.Name = "LeaseBook.Antiforgery";
            options.Cookie.SameSite = SameSiteMode.Lax;
            // Deliberately NOT set to CookieSecurePolicy.Always outside Development, and this is the
            // one cookie where that is the right call. DefaultAntiforgery.CheckSSLConfig reads this
            // property as an assertion about the *origin's* view of the request and throws
            // InvalidOperationException on every GetAndStoreTokens call when Request.IsHttps is
            // false. Behind an edge that terminates TLS, the origin sees plain HTTP on a request the
            // browser made over HTTPS, so that assertion is not ours to make here — making it 500s
            // the token endpoint and takes sign-in with it.
            //
            // The Secure flag this cookie needs comes from the pipeline instead:
            // CookieSecurity.UseLeaseBookCookiePolicy stamps it on every cookie on the way out,
            // without claiming anything about the scheme Kestrel observed. CookieSecurePolicyTests
            // asserts the emitted Set-Cookie header rather than this property, for that reason.
        });

        var mfaEnrolled = new MfaEnrolledRequirement();
        services.AddAuthorizationBuilder()
            .SetFallbackPolicy(new AuthorizationPolicyBuilder()
                .RequireAuthenticatedUser().AddRequirements(mfaEnrolled).Build())
            .AddPolicy(AuthPolicies.RequirePMAdmin, policy => policy
                .RequireRole(Roles.PMAdmin).AddRequirements(mfaEnrolled))
            .AddPolicy(AuthPolicies.RequirePMStaff, policy => policy
                .RequireRole(Roles.PMAdmin, Roles.PMStaff).AddRequirements(mfaEnrolled))
            .AddPolicy(AuthPolicies.RequireTenant, policy => policy
                .RequireAuthenticatedUser().RequireRole(Roles.Tenant)
                .RequireAssertion(c => !c.User.IsInRole(Roles.PMAdmin)
                    && !c.User.IsInRole(Roles.PMStaff) && !c.User.IsInRole(Roles.Owner)))
            // Exclusive persona: an Owner principal that also holds a staff or Tenant role is refused.
            .AddPolicy(AuthPolicies.RequireOwner, policy => policy
                .RequireAuthenticatedUser().RequireRole(Roles.Owner)
                .RequireAssertion(c => OwnerPersona.Admits(c.User)))
            .AddPolicy(AuthPolicies.AuthenticatedMfaExempt, policy => policy
                .RequireAuthenticatedUser());

        return services;
    }

    // Host-only delivery is a browser rule. Both ingress names share a keyring, so also
    // bind the protected ticket to the original Host, preserving the existing Identity events.
    private static void BindTicketToHost(CookieAuthenticationOptions options)
    {
        const string key = ".LeaseBook.SignInHost";
        var signingIn = options.Events.OnSigningIn;
        var validate = options.Events.OnValidatePrincipal;
        options.Events.OnSigningIn = context =>
        {
            context.Properties.Items[key] = context.Request.Host.Host;
            return signingIn(context);
        };
        options.Events.OnValidatePrincipal = async context =>
        {
            context.Properties.Items.TryGetValue(key, out var host);
            if (!string.Equals(host, context.Request.Host.Host, StringComparison.OrdinalIgnoreCase))
            {
                context.RejectPrincipal();
                await context.HttpContext.SignOutAsync(context.Scheme.Name);
                return;
            }

            await validate(context);
        };
    }

    private static Func<RedirectContext<CookieAuthenticationOptions>, Task> ApiAwareStatus(int statusCode) =>
        context =>
        {
            if (context.Request.Path.StartsWithSegments("/api"))
            {
                context.Response.StatusCode = statusCode;
                return Task.CompletedTask;
            }

            context.Response.Redirect(context.RedirectUri);
            return Task.CompletedTask;
        };

    /// <summary>
    /// The <see cref="ApiAwareStatus"/> shape, but writing the ADR-025 problem body rather than a
    /// bare status.
    ///
    /// An expired cookie is by far the most common error any signed-in operator meets, and it was
    /// the one error response in the product carrying neither a <c>code</c> nor a
    /// <c>correlationId</c> — <c>ErrorContractTests</c> could not see the gap, because it scans for
    /// direct <c>Results.Problem</c> calls and this path never made one. The SPA was left inferring
    /// "signed out" from a body-less 401 (#357).
    ///
    /// Writing a body means the response has started once the challenge returns, where the bare
    /// status write was idempotent. That is safe as long as one response takes at most one
    /// challenge: <c>AuthorizationMiddlewareResultHandler</c> issues one per scheme when a policy
    /// declares <c>AuthenticationSchemes</c>, and none of the policies above declare any. A second
    /// challenge on the same response would set a status on a started response and surface as a 500,
    /// so if a policy ever names two schemes, revisit this rather than the symptom.
    /// </summary>
    private static Func<RedirectContext<CookieAuthenticationOptions>, Task> ApiAwareProblem(
        int statusCode, string code, string detail) =>
        async context =>
        {
            if (context.Request.Path.StartsWithSegments("/api"))
            {
                await ProblemResults
                    .TypedProblem(context.HttpContext, code, detail, statusCode)
                    .ExecuteAsync(context.HttpContext);
                return;
            }

            context.Response.Redirect(context.RedirectUri);
        };
}
