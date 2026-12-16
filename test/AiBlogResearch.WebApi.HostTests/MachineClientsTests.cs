using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace AiBlogResearch.WebApi.HostTests;

/// <summary>
/// The machine clients (client credentials) the API ships with, read from the real configuration. Least privilege is pinned here: each
/// Copilot client holds one narrow scope, so Copilot can draft or read diagnostics but never publish, approve or read the legacy database.
/// </summary>
public sealed class MachineClientsTests : IClassFixture<WebApplicationFactory<Program>>
{
    private readonly WebApplicationFactory<Program> _factory;

    public MachineClientsTests(WebApplicationFactory<Program> factory)
    {
        _factory = factory.WithWebHostBuilder(builder =>
        {
            builder.UseSetting("Data:Mode", "Legacy");
            builder.UseSetting("ConnectionStrings:LegacySql", "Server=unused;Database=unused;User Id=u;Password=p;TrustServerCertificate=true");
            builder.UseSetting("Jwt:Issuer", "test");
            builder.UseSetting("Jwt:Audience", "test");
            builder.UseSetting("Jwt:SigningKey", "0123456789abcdef0123456789abcdef0123456789abcdef");
            builder.UseSetting("NQuadStore:Provider", "Memory");
        });
    }

    private Dictionary<string, string[]> Clients =>
        _factory.Services.GetRequiredService<IConfiguration>().GetSection("M2MClients:Clients").GetChildren()
            .ToDictionary(c => c["ClientId"]!, c => c.GetSection("Scopes").GetChildren().Select(s => s.Value!).ToArray());

    [Fact]
    public void Every_client_id_is_declared_once()
    {
        var ids = _factory.Services.GetRequiredService<IConfiguration>().GetSection("M2MClients:Clients").GetChildren().Select(c => c["ClientId"]).ToList();

        Assert.Equal(ids.Count, ids.Distinct(StringComparer.Ordinal).Count());
    }

    [Fact]
    public void Copilot_diagnostics_reads_diagnostics_and_nothing_else()
    {
        Assert.Equal(["mcp.diagnostics.read"], Clients["copilot-diagnostics"]);
    }

    [Fact]
    public void Copilot_author_drafts_and_reads_content_and_nothing_else()
    {
        Assert.Equal(["content.draft", "content.read"], Clients["copilot-author"]);
    }

    [Fact]
    public void No_copilot_client_holds_more_than_draft_read_content_or_diagnostics_read()
    {
        var allowed = new HashSet<string> { "content.draft", "content.read", "mcp.diagnostics.read" };

        var tooMuch = Clients.Where(c => c.Key.StartsWith("copilot-", StringComparison.Ordinal)).SelectMany(c => c.Value.Where(s => !allowed.Contains(s)).Select(s => $"{c.Key}: {s}")).ToList();

        Assert.True(tooMuch.Count == 0, "Beyond least privilege: " + string.Join("; ", tooMuch));
    }

    [Fact]
    public void The_copilot_diagnostics_secret_has_its_own_purpose_named_setting()
    {
        // Named for what it is for (ClientSecret__CopilotDiagnostics), derived from the client id by the shared rule.
        Assert.Equal("ClientSecret:CopilotDiagnostics", Adventures.Security.M2MClientSecretNames.KeyFor("copilot-diagnostics"));
    }
}
