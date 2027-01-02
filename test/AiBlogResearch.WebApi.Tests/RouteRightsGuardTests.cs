using Adventures.Identity.WebApi;
using Adventures.Diagnostics.WebApi;
using Adventures.Collaboration.WebApi;
using System.Reflection;
using Adventures.Entities;
using Adventures.Security;
using Adventures.WebApi;
using Adventures.Hosting;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Routing;
using Xunit;

using Adventures.Blog.WebApi;

namespace AiBlogResearch.WebApi.Tests;

/// <summary>
/// S2 guard: every route of the admin API is protected by a right, never a role name. This test fails the day someone adds a controller
/// (or an action) with no right, or goes back to the administrator-role policy, so a route cannot ship open by accident. A controller that
/// is deliberately not right-guarded must be listed here with the reason.
/// </summary>
public sealed class RouteRightsGuardTests
{
    /// <summary>Controllers that are not guarded by a right, and why. Anything not listed here must carry a right.</summary>
    private static readonly Dictionary<string, string> NotRightGuarded = new()
    {
        [nameof(AuthController)] = "sign-in, change password and rights of the caller: per action Authorize or AllowAnonymous",
        [nameof(M2MAuthController)] = "machine token endpoint, authenticated by the client secret",
        [nameof(ClientErrorsController)] = "anonymous browser error reports, capped",
        [nameof(HealthController)] = "health check",
        [nameof(RuntimeController)] = "one anonymous fact for the page: whether this is a local run on the live store; no dependencies",
        [nameof(StartupController)] = "anonymous: the answers of the public start-up routes in one, each read by the same rule as its own route (drafts and gated widgets only for a caller who holds the right)",
        [nameof(PublicController)] = "the public read side",
        [nameof(SiteController)] = "public site settings",
        [nameof(FeedController)] = "the public RSS feed: published posts only, no drafts, no author, no ids",
        [nameof(PublicWidgetsController)] = "anonymous: the rendered widgets of a zone (sanitised HTML and titles only)",
        [nameof(PublicLabelsController)] = "anonymous: the table of button and screen texts of the site language (words only, no data)",
        [nameof(SearchController)] = "anonymous: search of the published posts and pages (words only; rate limited; no draft or revision)",
        [nameof(PublicCommentsController)] = "anonymous: the approved comments of a post and the rate-limited comment form (new comments wait for approval)",
        [nameof(PublicContactController)] = "anonymous: whether the Contact plug-in is on, and the rate-limited, size-capped contact form with a honeypot (it e-mails the owner; the recipient is never returned)",
        [nameof(RecoveryController)] = "anonymous recovery without e-mail: hands out a one-time code and, only once a file named with it exists in App_Data on the host (proof of control of the installation), sets the password the owner chose; the answer is the same for every bad input before that proof, both calls are rate limited like sign-in, never a reset to a default password",
        [nameof(SetupController)] = "onboarding setup of a host that reaches no tenant: status and sign-in are anonymous (sign-in rate limited, one answer for every failure); every other action needs a setup token, which works on this API only (SetupTokenGuardMiddleware) and is re-checked against the platform switch on each call",
        [nameof(ProfileController)] ="the signed-in person edits their own profile",
        [nameof(EmailVerificationController)] = "the signed-in person verifies their own saved address (mail goes only to that address, link host checked against registered hosts); the confirm link is anonymous and answers every failure alike",
        [nameof(PasswordResetController)] = "anonymous by nature (the person has lost the password): asking always answers 204 and mails only a verified address after the response, the link host is checked, one plain failure for every bad link, three mails an hour per person",
        [nameof(TenantController)] = "which tenant the domain names; display only",
        [nameof(AdminMenuController)] = "the menu lists only what the caller rights allow",
        [nameof(AuthoringController)] = "machine scope policy (content.draft)",
        [nameof(PageAuthoringController)] = "machine scope policy (content.draft)",
        [nameof(ContentReadController)] = "machine scope policy (content.read): read-only, no write route",
        [nameof(CollaborationAuthoringController)] = "machine scope policy (content.draft)",
        [nameof(AuthorLanguagesController)] = "machine scope policy (content.draft): reads the keys and PROPOSES a language file, never applies one",
        [nameof(McpDiagnosticsController)] = "machine scope policy (mcp.diagnostics.read)",
    };

    private static IEnumerable<Type> Controllers() =>
        typeof(Adventures.Hosting.RuntimeController).Assembly.GetTypes().Concat(typeof(TenantController).Assembly.GetTypes()).Concat(typeof(AuthoringController).Assembly.GetTypes()).Concat(typeof(CollaborationController).Assembly.GetTypes()).Concat(typeof(HealthController).Assembly.GetTypes())
            .Where(t => typeof(ControllerBase).IsAssignableFrom(t) && !t.IsAbstract);

    private static IEnumerable<MethodInfo> Actions(Type controller) =>
        controller.GetMethods(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly)
            .Where(m => m.GetCustomAttributes().Any(a => a is HttpMethodAttribute));

    private static bool HasRight(MemberInfo member) =>
        member.GetCustomAttributes(inherit: true).Any(a => a is AdminRightsAttribute or RequireRightAttribute)
        || (member is MethodInfo && member.GetCustomAttributes(inherit: true).Any(a => a is AllowAnonymousAttribute));

    private static bool HasRequiredActionGuard(MethodInfo action)
    {
        var controller = action.DeclaringType!;
        if (controller != typeof(ResearchSessionController) || action.Name != nameof(ResearchSessionController.End))
            return HasRight(action);

        // The caller must be able to revoke their own session after losing Settings Manage.
        return (controller.IsDefined(typeof(AuthorizeAttribute), inherit: true) || action.IsDefined(typeof(AuthorizeAttribute), inherit: true))
            && !controller.IsDefined(typeof(AllowAnonymousAttribute), inherit: true)
            && !action.IsDefined(typeof(AllowAnonymousAttribute), inherit: true);
    }

    [Fact]
    public void NoRouteStillUsesTheAdministratorRolePolicy()
    {
        var offenders = Controllers()
            .SelectMany(c => new MemberInfo[] { c }.Concat(Actions(c)))
            .Where(m => m.GetCustomAttributes<AuthorizeAttribute>(inherit: true).Any(a => a.Policy == WellKnownClaims.TenantAdminPolicy || a.Roles is not null))
            .Select(m => m is Type t ? t.Name : $"{m.DeclaringType!.Name}.{m.Name}")
            .ToList();

        Assert.True(offenders.Count == 0, "Guard these with a right: " + string.Join(", ", offenders));
    }

    [Fact]
    public void EveryControllerCarriesARight_OrIsListedWithItsReason()
    {
        var unguarded = Controllers()
            .Where(c => !NotRightGuarded.ContainsKey(c.Name))
            .Where(c => !HasRight(c) && !Actions(c).All(HasRequiredActionGuard))
            .Select(c => c.Name)
            .ToList();

        Assert.True(unguarded.Count == 0, "No right on: " + string.Join(", ", unguarded));
    }

    [Fact]
    public void EveryEntityControllerNamesARightForAllFourVerbs_SoNoVerbIsLeftToBeRefusedByAccident()
    {
        var incomplete = Controllers()
            .Where(c => c.GetCustomAttribute<AdminRightsAttribute>() is { } rights
                        && (rights.Read is null || rights.Create is null || rights.Update is null || rights.Delete is null))
            .Select(c => c.Name)
            .ToList();
        var entityControllersWithout = Controllers()
            .Where(c => IsEntityController(c) && c.GetCustomAttribute<AdminRightsAttribute>() is null && !NotRightGuarded.ContainsKey(c.Name))
            .Select(c => c.Name)
            .ToList();

        Assert.True(incomplete.Count == 0, "A verb has no right on: " + string.Join(", ", incomplete));
        Assert.True(entityControllersWithout.Count == 0, "Entity controller without AdminRights: " + string.Join(", ", entityControllersWithout));
    }

    private static bool IsEntityController(Type type)
    {
        for (var baseType = type.BaseType; baseType is not null; baseType = baseType.BaseType)
        {
            if (baseType.IsGenericType && baseType.GetGenericTypeDefinition().Name.StartsWith("AdminEntityControllerBase", StringComparison.Ordinal))
            {
                return true;
            }
        }

        return false;
    }

    [Fact]
    public void EveryRightNamedOnARouteOrMenuEntryExists()
    {
        var named = Controllers()
            .SelectMany(c => new MemberInfo[] { c }.Concat(Actions(c)))
            .SelectMany(m => m.GetCustomAttributes(inherit: true))
            .SelectMany(a => a switch
            {
                RequireRightAttribute require => [require.Right],
                AdminRightsAttribute admin => new[] { admin.Read, admin.Create, admin.Update, admin.Delete }.Where(r => r is not null).Select(r => r!),
                _ => [],
            })
            .Concat(ComposedMenu.Catalog().All.Select(item => item.RequiredRight ?? string.Empty))
            .Distinct()
            .ToList();

        Assert.DoesNotContain(string.Empty, named); // every menu entry names a right
        Assert.All(named, right => Assert.True(Rights.IsKnown(right), $"Unknown right {right}"));
    }
}
