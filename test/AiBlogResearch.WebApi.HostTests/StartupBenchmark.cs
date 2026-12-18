using System.Collections.Concurrent;
using System.Diagnostics;
using System.Text;
using Adventures.Blog;
using Adventures.WebApi;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Xunit;
using Xunit.Abstractions;

namespace AiBlogResearch.WebApi.HostTests;

/// <summary>
/// The start-up answer's cost against a real PostgreSQL store, so a tuning change can be judged by numbers. Opt-in: nothing runs unless STARTUP_BENCH=1 and
/// <c>ConnectionStrings:Postgres</c> resolves (user-secrets). Every round is one anonymous GET /api/public/startup through the real pipeline. A cold round
/// forgets the public content cache first: that is what the first visitor after every expiry, deploy or write pays. A warm round is what everyone else
/// pays. Each part of the answer is timed by wrapping its registration, and each database command is heard from Npgsql's activities, so the report can say
/// where a cold read goes: how many commands, how long each takes, which part ran them. A near-zero command time (a local database) shows the code's own
/// cost; the same run against a remote store shows what the network adds, which is the number that matters in production.
/// Run: <c>$env:STARTUP_BENCH='1'; dotnet test test\AiBlogResearch.WebApi.HostTests --filter StartupBenchmark --logger "console;verbosity=detailed"</c>
/// The report is also written to <c>startup-bench.md</c> beside the test assembly (never committed). Reads only, apart from what any normal start does
/// (a pending baseline seed).
/// </summary>
public sealed class StartupBenchmark(ITestOutputHelper output)
{
    // STARTUP_BENCH_COLD / STARTUP_BENCH_WARM lower the rounds for a remote store (a cold read there takes seconds and loads a shared database)
    private static readonly int ColdRounds = Rounds("STARTUP_BENCH_COLD", 15);
    private static readonly int WarmRounds = Rounds("STARTUP_BENCH_WARM", 30);

    private static int Rounds(string name, int fallback) =>
        int.TryParse(Environment.GetEnvironmentVariable(name), out var n) && n > 0 ? n : fallback;

    private static readonly ConcurrentQueue<(string Path, double Ms)> PartSink = new();
    private static readonly ConcurrentQueue<(string Statement, double Ms)> CommandSink = new();

    private static string LastBody = string.Empty;

    private sealed record Round(double Total, IReadOnlyList<(string Path, double Ms)> Parts, IReadOnlyList<(string Statement, double Ms)> Commands);

    [Fact]
    public async Task ColdAndWarmStartUp()
    {
        if (Environment.GetEnvironmentVariable("STARTUP_BENCH") != "1")
        {
            return; // opt-in, like the live-Postgres tests
        }

        var wantStacks = Environment.GetEnvironmentVariable("STARTUP_BENCH_STACKS") == "1";
        var stacks = new ConcurrentDictionary<string, int>();
        using var listener = new ActivityListener
        {
            ShouldListenTo = source => source.Name == "Npgsql",
            Sample = (ref ActivityCreationOptions<ActivityContext> _) => ActivitySamplingResult.AllData,
            // STARTUP_BENCH_STACKS=1: which code asks for each kind of command (the application frames of the call, deduplicated), to find the callers worth fixing
            ActivityStarted = activity =>
            {
                if (!wantStacks)
                {
                    return;
                }

                var frames = new StackTrace(1, false).GetFrames()
                    .Select(f => f.GetMethod())
                    .Where(m => m?.DeclaringType?.FullName is { } type && (type.StartsWith("Adventures.", StringComparison.Ordinal) || type.StartsWith("AiBlogResearch.", StringComparison.Ordinal))
                        && !type.Contains("StartupBenchmark", StringComparison.Ordinal))
                    .Select(m => $"{m!.DeclaringType!.Name}.{m.Name}")
                    .Take(7);
                stacks.AddOrUpdate(string.Join(" <- ", frames), 1, (_, n) => n + 1);
            },
            ActivityStopped = activity =>
            {
                var statement = (activity.GetTagItem("db.statement") ?? activity.GetTagItem("db.query.text")) as string;
                if (!string.IsNullOrWhiteSpace(statement))
                {
                    CommandSink.Enqueue((statement, activity.Duration.TotalMilliseconds));
                }
            },
        };
        ActivitySource.AddActivityListener(listener);

        using var factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseSetting("Jwt:Issuer", "bench");
            builder.UseSetting("Jwt:Audience", "bench");
            builder.UseSetting("Jwt:SigningKey", "0123456789abcdef0123456789abcdef0123456789abcdef");
            // Tenancy:CacheSeconds stays at its default (60): the tenant of a host is remembered, as in production.
            // The slow-request recorder is off: against the live store it would write this run's slow requests into the production exception log (it did, once, on the first live run).
            builder.UseSetting("Performance:Enabled", "false");
            builder.ConfigureTestServices(services =>
            {
                // time every part of the answer without touching the code under test
                foreach (var registration in services.Where(d => d.ServiceType == typeof(StartupSection)).ToList())
                {
                    var section = (StartupSection)registration.ImplementationInstance!;
                    services.Remove(registration);
                    services.AddSingleton(new StartupSection(section.Path, async (context, ct) =>
                    {
                        var started = Stopwatch.GetTimestamp();
                        try
                        {
                            return await section.ReadAsync(context, ct);
                        }
                        finally
                        {
                            PartSink.Enqueue((section.Path, Stopwatch.GetElapsedTime(started).TotalMilliseconds));
                        }
                    }));
                }
            });
        });

        var store = factory.Services.GetRequiredService<IConfiguration>().GetConnectionString("Postgres");
        if (string.IsNullOrWhiteSpace(store))
        {
            output.WriteLine("No ConnectionStrings:Postgres (user-secrets): nothing to measure.");
            return;
        }

        var cache = factory.Services.GetRequiredService<PublicContentCache>();
        using var client = factory.CreateClient();
        await TimeAsync(client); // JIT, connection pool and term cache: a process that has served one request, as production has

        var cold = new List<Round>();
        for (var i = 0; i < ColdRounds; i++)
        {
            cache.Invalidate();
            cold.Add(await TimeAsync(client));
        }

        var warm = new List<Round>();
        for (var i = 0; i < WarmRounds; i++)
        {
            warm.Add(await TimeAsync(client));
        }

        var report = new StringBuilder();
        report.AppendLine($"# Start-up benchmark ({DateTimeOffset.UtcNow:u})").AppendLine();
        report.AppendLine($"Store: {LiveDataMode.Describe(store)}; {ColdRounds} cold and {WarmRounds} warm rounds of GET /api/public/startup as an anonymous visitor.").AppendLine();
        Describe(report, "Cold (public content cache forgotten before each round)", cold);
        Describe(report, "Warm (answer remembered)", warm);
        if (wantStacks)
        {
            report.AppendLine("## Callers of database commands, all rounds (count, application frames, newest call first)").AppendLine();
            foreach (var (stack, count) in stacks.OrderByDescending(p => p.Value).Take(25))
            {
                report.AppendLine($"- {count} x {stack}");
            }
        }

        output.WriteLine(report.ToString());
        await File.WriteAllTextAsync(Path.Combine(AppContext.BaseDirectory, "startup-bench.md"), report.ToString());
        // the answer itself (public content only), so a tuning change can be proved not to change what a visitor receives: compare it with another build's
        await File.WriteAllTextAsync(Path.Combine(AppContext.BaseDirectory, "startup-body.json"), LastBody);
    }

    private static async Task<Round> TimeAsync(HttpClient client)
    {
        PartSink.Clear();
        CommandSink.Clear();
        var started = Stopwatch.GetTimestamp();
        using var response = await client.GetAsync("/api/public/startup");
        response.EnsureSuccessStatusCode();
        LastBody = await response.Content.ReadAsStringAsync();
        var total = Stopwatch.GetElapsedTime(started).TotalMilliseconds;
        return new Round(total, [.. PartSink], [.. CommandSink]);
    }

    private static void Describe(StringBuilder report, string title, List<Round> rounds)
    {
        report.AppendLine($"## {title}").AppendLine();
        report.AppendLine($"Request: median {Median(rounds.Select(r => r.Total)):F0} ms, slowest {rounds.Max(r => r.Total):F0} ms, fastest {rounds.Min(r => r.Total):F0} ms.").AppendLine();
        report.AppendLine($"Database commands per request: median {Median(rounds.Select(r => (double)r.Commands.Count)):F0}; their time added up: median {Median(rounds.Select(r => r.Commands.Sum(c => c.Ms))):F0} ms.").AppendLine();

        if (rounds.Any(r => r.Parts.Count > 0))
        {
            report.AppendLine("| Part | median ms | slowest ms |").AppendLine("|---|---:|---:|");
            foreach (var path in rounds.SelectMany(r => r.Parts).Select(p => p.Path).Distinct())
            {
                var times = rounds.Select(r => r.Parts.Where(p => p.Path == path).Sum(p => p.Ms)).ToList();
                report.AppendLine($"| {path} | {Median(times):F1} | {times.Max():F1} |");
            }

            report.AppendLine();
        }

        if (rounds.Any(r => r.Commands.Count > 0))
        {
            report.AppendLine("| Command (first 90 characters) | runs per request | median ms each | slowest ms |").AppendLine("|---|---:|---:|---:|");
            foreach (var group in rounds.SelectMany(r => r.Commands).GroupBy(c => Shorten(c.Statement)).OrderByDescending(g => g.Sum(c => c.Ms)))
            {
                var each = group.Select(c => c.Ms).ToList();
                report.AppendLine($"| `{group.Key}` | {(double)group.Count() / rounds.Count:F1} | {Median(each):F1} | {each.Max():F1} |");
            }

            report.AppendLine();
        }
    }

    private static string Shorten(string statement)
    {
        var one = string.Join(' ', statement.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
        return (one.Length <= 90 ? one : one[..90]).Replace("|", "/", StringComparison.Ordinal);
    }

    private static double Median(IEnumerable<double> values)
    {
        var sorted = values.Order().ToList();
        return sorted.Count == 0 ? 0 : sorted[sorted.Count / 2];
    }
}
