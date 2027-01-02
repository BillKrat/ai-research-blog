using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Claims;
using Adventures.Entities;
using Adventures.Identity;
using Adventures.Identity.WebApi;
using Adventures.Security;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace AiBlogResearch.WebApi.HostTests;

public sealed class ResearchSessionHostTests
{
    [Fact]
    public async Task ResearchSessionRequiresPasswordAndTabProofAndCanBeRevoked()
    {
        var rights = new TestRights();
        using var factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseSetting("Data:Mode", "New");
            builder.UseSetting("NQuadStore:Provider", "Memory");
            builder.UseSetting("Jwt:Issuer", "test");
            builder.UseSetting("Jwt:Audience", "test");
            builder.UseSetting("Jwt:SigningKey", "0123456789abcdef0123456789abcdef0123456789abcdef");
            builder.ConfigureTestServices(services =>
            {
                services.AddScoped<ITenantResolver, TestTenant>();
                services.AddScoped<IRightsResolver>(_ => rights);
                services.AddScoped<IUserAccountService, TestAccounts>();
            });
        });
        using var client = factory.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new Uri("https://a.test") });
        var subject = Guid.NewGuid();
        var jwt = factory.Services.GetRequiredService<IJwtTokenService>();
        void UseAccessToken(string token) => client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        const string url = "/api/auth/research-session";
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.DeleteAsync(url)).StatusCode);
        UseAccessToken(jwt.IssueToken(subject.ToString(), [new(ClaimTypes.Name, "editor"), new(WellKnownClaims.Tenant, "a.test")]).AccessToken);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PostAsJsonAsync(url, new { password = "test-password" })).StatusCode);
        UseAccessToken(jwt.IssueToken(subject.ToString(), [new(ClaimTypes.Name, "admin"), new(WellKnownClaims.Tenant, "a.test")]).AccessToken);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync(url, new { password = "wrong" })).StatusCode);

        using var start = await client.PostAsJsonAsync(url, new { password = "test-password" });
        start.EnsureSuccessStatusCode();
        var token = (await start.Content.ReadFromJsonAsync<ResearchSessionController.SessionToken>())!;
        Assert.NotNull(token.Proof);
        Assert.True(token.ExpiresAtUtc < token.EndsAtUtc);
        UseAccessToken(token.AccessToken);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.PostAsJsonAsync(url + "/renew", new { proof = "wrong" })).StatusCode);

        using var renew = await client.PostAsJsonAsync(url + "/renew", new { proof = token.Proof });
        renew.EnsureSuccessStatusCode();
        var renewed = (await renew.Content.ReadFromJsonAsync<ResearchSessionController.SessionToken>())!;
        Assert.Equal(token.EndsAtUtc, renewed.EndsAtUtc);
        Assert.Null(renewed.Proof);
        UseAccessToken(renewed.AccessToken);
        rights.CanManageSettings = false;
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PostAsJsonAsync(url + "/renew", new { proof = token.Proof })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync(url)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/auth/whoami")).StatusCode);
    }

    private sealed class TestTenant : ITenantResolver
    {
        public Task<CurrentTenant> ResolveAsync(string? host, string? fallbackDomain = null, CancellationToken cancellationToken = default) =>
            Task.FromResult(new CurrentTenant("site-a", "Site A", "a.test", host ?? "", TenantMatch.Domain));
    }

    private sealed class TestRights : IRightsResolver
    {
        public bool CanManageSettings { get; set; } = true;

        public Task<IReadOnlySet<string>> ResolveAsync(string userName, IEnumerable<string> signInRoles, string tenantId,
            CancellationToken cancellationToken = default) => Task.FromResult<IReadOnlySet<string>>(
                CanManageSettings && userName == "admin" ? new HashSet<string> { Rights.SettingsManage } : new HashSet<string>());
        public Task<IReadOnlySet<string>> ResolveIfRoleAsync(string userName, string roleId, string roleRights, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();
        public Task<IReadOnlySet<string>> ResolveAcrossTenantsAsync(string userName, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();
    }

    private sealed class TestAccounts : IUserAccountService, IResearchSessionAccounts
    {
        public Task<ResearchIdentity?> VerifyAsync(string tenant, string username, Guid subject, string password, CancellationToken cancellationToken) =>
            password == "test-password" ? CurrentAsync(tenant, username, subject, cancellationToken) : Task.FromResult<ResearchIdentity?>(null);
        public Task<ResearchIdentity?> CurrentAsync(string tenant, string username, Guid subject, CancellationToken cancellationToken) =>
            Task.FromResult<ResearchIdentity?>(new(new(subject, tenant, "", username, "", "", UserStatus.Active, []), "version-1"));
        public Task<LoginResult> LoginAsync(string tenant, string username, string password, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();
        public Task<ChangePasswordResult> ChangePasswordAsync(Guid userId, string currentPassword, string newPassword, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();
    }
}
