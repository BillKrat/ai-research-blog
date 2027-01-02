using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Text.Json;
using Adventures.Collaboration;
using Adventures.Entities;
using Adventures.Security;
using Adventures.Tools;
using Adventures.WebApi;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace AiBlogResearch.WebApi.HostTests;

public sealed class ChatEvidenceHostTests
{
    [Fact]
    public async Task PreviewWorksWithAiOffAndChecksBothTheItemAndDiagnosticsAccess()
    {
        using var factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseSetting("Data:Mode", "New");
            builder.UseSetting("NQuadStore:Provider", "Memory");
            builder.UseSetting("Jwt:Issuer", "test");
            builder.UseSetting("Jwt:Audience", "test");
            builder.UseSetting("Jwt:SigningKey", "0123456789abcdef0123456789abcdef0123456789abcdef");
            builder.UseSetting("CollaborationChat:Provider", "");
            builder.UseSetting("CollaborationChat:Model", "");
            builder.UseSetting("CollaborationChat:ApiKey", "");
            builder.ConfigureTestServices(services =>
            {
                services.AddScoped<ITenantResolver, TestTenant>();
                services.AddScoped<IRightsResolver, TestRights>();
            });
        });

        var itemId = Guid.NewGuid().ToString();
        using (var scope = factory.Services.CreateScope())
        {
            var services = scope.ServiceProvider;
            services.GetRequiredService<RequestTenant>().Set(TestTenant.Site);
            var item = new CollaborationItem(services.GetRequiredService<EntitySchemaOf<CollaborationItem>>().Schema);
            item.Set("Id", itemId, itemId);
            item.Set("Kind", Guid.NewGuid().ToString(), "Research");
            await services.GetRequiredService<IEntityRepository<CollaborationItem>>().CreateAsync(item);
        }

        using var admin = Client(factory, "diagnostic-writer");
        using var writer = Client(factory, "writer");
        using var reader = Client(factory, "diagnostic-reader");
        using var count = await admin.GetAsync("/api/admin/exceptions/count");
        Assert.Equal(HttpStatusCode.OK, count.StatusCode);
        var id = Assert.Single(count.Headers.GetValues(CorrelationIdMiddleware.HeaderName));
        var chat = $"/api/collaboration/{itemId}/chat";
        var preview = chat + $"/evidence/badge-count?reference={id}";
        var settings = await admin.GetFromJsonAsync<JsonElement>(chat);
        Assert.False(settings.GetProperty("enabled").GetBoolean());
        Assert.Equal("badge-count", settings.GetProperty("evidenceSources")[0].GetProperty("key").GetString());
        var result = await admin.GetFromJsonAsync<ChatEvidencePreview>(preview);
        Assert.Contains($"Correlation ID: {id}", result!.Text);
        Assert.Contains("GET /api/admin/exceptions/count", result.Text);
        Assert.Equal(HttpStatusCode.NotFound, (await writer.GetAsync(preview)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await reader.GetAsync(preview)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync(preview.Replace(itemId, Guid.NewGuid().ToString()))).StatusCode);

        using var unrelated = await admin.GetAsync("/api/auth/whoami");
        var unrelatedId = Assert.Single(unrelated.Headers.GetValues(CorrelationIdMiddleware.HeaderName));
        var missing = await admin.GetFromJsonAsync<ChatEvidencePreview>(preview.Replace(id, unrelatedId));
        Assert.Null(missing!.Text);
        Assert.Contains("No recent badge count evidence", missing.Message);
    }

    private static HttpClient Client(WebApplicationFactory<Program> factory, string user)
    {
        var client = factory.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new Uri("https://api.a.test") });
        var token = factory.Services.GetRequiredService<IJwtTokenService>().IssueToken(Guid.NewGuid().ToString(),
            [new Claim(ClaimTypes.Name, user), new Claim(WellKnownClaims.Tenant, "a.test")]);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token.AccessToken);
        return client;
    }

    private sealed class TestTenant : ITenantResolver
    {
        public static CurrentTenant Site { get; } = new("site-a", "Site A", "a.test", "api.a.test", TenantMatch.Domain);
        public Task<CurrentTenant> ResolveAsync(string? host, string? fallbackDomain = null, CancellationToken cancellationToken = default) =>
            Task.FromResult(Site);
    }

    private sealed class TestRights : IRightsResolver
    {
        public Task<IReadOnlySet<string>> ResolveAsync(string userName, IEnumerable<string> signInRoles, string tenantId,
            CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlySet<string>>(userName switch
            {
                "diagnostic-writer" => new HashSet<string> { Rights.CollaborationRead, Rights.CollaborationWrite, Rights.DiagnosticsRead },
                "diagnostic-reader" => new HashSet<string> { Rights.CollaborationRead, Rights.DiagnosticsRead },
                _ => new HashSet<string> { Rights.CollaborationRead, Rights.CollaborationWrite }
            });

        public Task<IReadOnlySet<string>> ResolveIfRoleAsync(string userName, string roleId, string roleRights,
            CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<IReadOnlySet<string>> ResolveAcrossTenantsAsync(string userName, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();
    }
}
