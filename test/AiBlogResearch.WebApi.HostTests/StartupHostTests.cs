using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Text.Json;
using System.Text.Json.Nodes;
using Adventures.Blog;
using Adventures.Data.NQuad;
using Adventures.Entities;
using Adventures.Security;
using Adventures.WebApi;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace AiBlogResearch.WebApi.HostTests;

/// <summary>
/// The start-up answer and the public content cache through the real pipeline: one answer holds exactly what the routes the first screen used to ask one by
/// one would answer this caller; public reads are remembered per tenant; a write through the API shows at once.
/// </summary>
public sealed class StartupHostTests
{
    private static readonly string[] Parts =
    [
        "/api/public/contact", "/api/public/home", "/api/public/labels", "/api/public/menu", "/api/public/site",
        "/api/public/widgets/footer", "/api/public/widgets/header", "/api/public/widgets/left", "/api/public/widgets/right",
        "/api/runtime", "/api/setup/status",
    ];

    private sealed class TwoTenants : ITenantResolver
    {
        public Task<CurrentTenant> ResolveAsync(string? host, string? fallbackDomain = null, CancellationToken cancellationToken = default)
        {
            var name = (host ?? string.Empty).Split(':')[0].ToLowerInvariant();
            foreach (var domain in new[] { "acme.test", "other.test" })
            {
                if (name == domain || name.EndsWith("." + domain, StringComparison.Ordinal))
                {
                    return Task.FromResult(new CurrentTenant(domain.Split('.')[0] + "-id", domain, domain, host ?? string.Empty, TenantMatch.Domain));
                }
            }

            return Task.FromResult(new CurrentTenant(null, null, null, host ?? string.Empty, TenantMatch.None));
        }
    }

    /// <summary>Every signed-in caller holds every right, so a token stands for an administrator; an anonymous one holds none.</summary>
    private sealed class SignedInMayDoAll : IRightsAuthorizer
    {
        public Task<IReadOnlySet<string>> RightsOfAsync(ClaimsPrincipal user, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlySet<string>>(new HashSet<string>());

        public Task<bool> IsAllowedAsync(ClaimsPrincipal user, string right, CancellationToken cancellationToken = default) =>
            Task.FromResult(user.Identity?.IsAuthenticated == true);
    }

    private sealed class Fixed(string key) : IGraphScope
    {
        public string TenantKey { get; } = key;
    }

    private static WebApplicationFactory<Program> Host() =>
        new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseSetting("Jwt:Issuer", "test");
            builder.UseSetting("Jwt:Audience", "test");
            builder.UseSetting("Jwt:SigningKey", "0123456789abcdef0123456789abcdef0123456789abcdef");
            builder.UseSetting("NQuadStore:Provider", "Memory");
            builder.UseSetting("Tenancy:CacheSeconds", "0");
            // The setup route's own controller needs a sign-in store to be built. Point it at an address nothing answers, over whatever a developer machine's
            // user-secrets hold, so this host behaves the same on every machine (CI has none); nothing here connects to it.
            builder.ConfigureAppConfiguration((_, configuration) =>
                configuration.AddInMemoryCollection(new Dictionary<string, string?> { ["ConnectionStrings:Postgres"] = "Host=127.0.0.1;Port=1;Database=none;Username=none" }));
            builder.ConfigureTestServices(services =>
            {
                services.AddScoped<ITenantResolver>(_ => new TwoTenants());
                services.AddScoped<IFirstRunSite, NoFirstRunSite>();
                services.AddScoped<IRightsAuthorizer, SignedInMayDoAll>();
            });
        });

    private static HttpClient As(WebApplicationFactory<Program> factory, string host, bool signedIn = false)
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Host = host;
        if (signedIn)
        {
            var token = factory.Services.GetRequiredService<IJwtTokenService>().IssueClientToken("claude-author", ["content.draft"]).AccessToken;
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        }

        return client;
    }

    private static async Task SeedAsync<T>(
        WebApplicationFactory<Program> factory, string tenantKey, string baseIri, string typeIri, Func<EntitySchema, T> create, params (string Name, object Value)[] values)
        where T : DynamicEntity
    {
        var schema = factory.Services.GetRequiredService<EntitySchemaOf<T>>().Schema;
        var repository = new NQuadEntityRepository<T>(
            factory.Services.GetRequiredService<INQuadStore>(), schema, baseIri, typeIri, BlogConstants.Content.DefaultGraph, create, scope: new Fixed(tenantKey));
        var entity = create(schema);
        var id = Guid.NewGuid().ToString();
        entity.Set("Id", id, id);
        foreach (var (name, value) in values)
        {
            entity.Set(name, Guid.NewGuid().ToString(), value);
        }

        await repository.CreateAsync(entity);
    }

    private static Task SeedPostAsync(WebApplicationFactory<Program> factory, string tenantKey, string title, bool published = true) =>
        SeedAsync(factory, tenantKey, BlogConstants.Content.PostBaseIri, BlogConstants.Content.PostTypeIri, s => new Post(s),
            ("Title", title), ("Slug", title.ToLowerInvariant().Replace(' ', '-')), ("IsPublished", published), ("DatePublished", DateTimeOffset.UtcNow));

    private static Task SeedFrontPageAsync(WebApplicationFactory<Program> factory, string tenantKey, string title, bool published = true, bool front = true) =>
        SeedAsync(factory, tenantKey, BlogConstants.Content.PageBaseIri, BlogConstants.Content.PageTypeIri, s => new Page(s),
            ("Title", title), ("Slug", title.ToLowerInvariant().Replace(' ', '-')), ("Content", "Hello"), ("IsPublished", published),
            ("IsFrontPage", front), ("ShowInList", true));

    private static async Task<JsonObject> AnswersAsync(HttpClient client)
    {
        var response = await client.GetAsync("/api/public/startup");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("no-store", response.Headers.CacheControl?.ToString());
        return (await response.Content.ReadFromJsonAsync<JsonObject>())!["answers"]!.AsObject();
    }

    private static async Task AssertEveryPartEqualsItsRouteAsync(HttpClient client)
    {
        var answers = await AnswersAsync(client);

        Assert.Equal(Parts, answers.Select(a => a.Key).Order(StringComparer.Ordinal).ToArray());
        foreach (var (path, answer) in answers)
        {
            var response = await client.GetAsync(path);
            Assert.True(response.IsSuccessStatusCode, $"{path} answered {response.StatusCode}");
            var body = await response.Content.ReadAsStringAsync();
            var expected = response.StatusCode == HttpStatusCode.NoContent ? null : JsonNode.Parse(body);
            Assert.True(JsonNode.DeepEquals(expected, answer), $"{path}: route answered {body}, start-up answered {answer?.ToJsonString() ?? "null"}");
        }
    }

    [Fact]
    public async Task ForAVisitor_EveryPartIsWhatItsOwnRouteAnswers()
    {
        using var factory = Host();
        await SeedPostAsync(factory, "acme-id", "A post");
        await SeedFrontPageAsync(factory, "acme-id", "Front");
        await SeedFrontPageAsync(factory, "acme-id", "Hidden page", published: false, front: false);

        await AssertEveryPartEqualsItsRouteAsync(As(factory, "api.acme.test"));
        var answers = await AnswersAsync(As(factory, "api.acme.test"));
        Assert.Equal("Front", (string?)answers["/api/public/home"]!["title"]);
        Assert.DoesNotContain("Hidden page", answers.ToJsonString());
    }

    [Fact]
    public async Task ForAnAdministrator_ThePartsCarryTheSameDraftsAsTheRoutes_AndAVisitorNeverGetsThemAfterwards()
    {
        using var factory = Host();
        await SeedFrontPageAsync(factory, "acme-id", "Hidden page", published: false, front: false);

        await AssertEveryPartEqualsItsRouteAsync(As(factory, "api.acme.test", signedIn: false));
        var administrator = await AnswersAsync(As(factory, "api.acme.test", signedIn: true));
        var visitor = await AnswersAsync(As(factory, "api.acme.test"));

        Assert.Contains("Hidden page", administrator.ToJsonString());
        Assert.DoesNotContain("Hidden page", visitor.ToJsonString());
    }

    [Fact]
    public async Task ASiteWithNoFrontPageSaysSo()
    {
        using var factory = Host();

        var answers = await AnswersAsync(As(factory, "api.acme.test"));

        Assert.True(answers.ContainsKey("/api/public/home"));
        Assert.Null(answers["/api/public/home"]);
    }

    [Fact]
    public async Task OneTenantsAnswerNeverHoldsAnothers_AndAnAddressWithNoTenantIs404()
    {
        using var factory = Host();
        await SeedFrontPageAsync(factory, "acme-id", "Acme front");
        await SeedFrontPageAsync(factory, "other-id", "Other front");

        var acme = (await AnswersAsync(As(factory, "api.acme.test"))).ToJsonString();
        var other = (await AnswersAsync(As(factory, "api.other.test"))).ToJsonString();
        var nobody = await As(factory, "unbound.example").GetAsync("/api/public/startup");

        Assert.Contains("Acme front", acme);
        Assert.DoesNotContain("Other front", acme);
        Assert.Contains("Other front", other);
        Assert.DoesNotContain("Acme front", other);
        Assert.Equal(HttpStatusCode.NotFound, nobody.StatusCode);
    }

    /// <summary>The host with one more part that says how many times the parts have been read.</summary>
    private static WebApplicationFactory<Program> CountingHost()
    {
        var reads = 0;
        return Host().WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
            services.AddStartupSection("/api/test/reads", (_, _) => Task.FromResult<object?>(Interlocked.Increment(ref reads)))));
    }

    private static async Task<int> ReadsAsync(HttpClient client) => (int)(await AnswersAsync(client))["/api/test/reads"]!;

    [Fact]
    public async Task AVisitorsStartUpAnswerIsRememberedPerTenant_UntilSomethingIsWrittenThroughTheApi()
    {
        using var factory = CountingHost();
        var acme = As(factory, "api.acme.test");
        var other = As(factory, "api.other.test");

        Assert.Equal(1, await ReadsAsync(acme));
        Assert.Equal(1, await ReadsAsync(acme));
        Assert.Equal(2, await ReadsAsync(other));
        Assert.Equal(1, await ReadsAsync(acme));
        await acme.PostAsJsonAsync("/api/client-errors", new { message = "x" });

        Assert.Equal(3, await ReadsAsync(acme));
    }

    [Fact]
    public async Task TwoNamesOfOneTenantEachGetTheirOwnAnswer_BecauseTheSetupPartNamesTheHost()
    {
        using var factory = Host();

        var api = await AnswersAsync(As(factory, "api.acme.test"));
        var www = await AnswersAsync(As(factory, "www.acme.test"));

        Assert.Equal("api.acme.test", (string?)api["/api/setup/status"]!["host"]);
        Assert.Equal("www.acme.test", (string?)www["/api/setup/status"]!["host"]);
    }

    [Fact]
    public async Task ASignedInCallersStartUpAnswerIsReadEveryTime_AndNeverHandedToAVisitor()
    {
        using var factory = CountingHost();
        var administrator = As(factory, "api.acme.test", signedIn: true);
        Assert.Equal(1, await ReadsAsync(administrator));
        Assert.Equal(2, await ReadsAsync(administrator));

        await SeedFrontPageAsync(factory, "acme-id", "Hidden page", published: false, front: false);

        Assert.Contains("Hidden page", (await AnswersAsync(administrator)).ToJsonString());
        Assert.DoesNotContain("Hidden page", (await AnswersAsync(As(factory, "api.acme.test"))).ToJsonString());
    }

    [Fact]
    public async Task PublicReadsAreRemembered_AndAWriteThroughTheApiShowsAtOnce()
    {
        using var factory = Host();
        var visitor = As(factory, "api.acme.test");
        await SeedPostAsync(factory, "acme-id", "First post");
        Assert.Contains("First post", await visitor.GetStringAsync("/api/public/posts"));

        // written behind the API's back (as another program would): the remembered answer still holds
        await SeedPostAsync(factory, "acme-id", "Second post");
        Assert.DoesNotContain("Second post", await visitor.GetStringAsync("/api/public/posts"));

        // any write that goes through the API forgets it
        var write = await visitor.PostAsJsonAsync("/api/client-errors", new { message = "x" });
        Assert.NotEqual(HttpStatusCode.TooManyRequests, write.StatusCode);
        Assert.Contains("Second post", await visitor.GetStringAsync("/api/public/posts"));
    }
}
