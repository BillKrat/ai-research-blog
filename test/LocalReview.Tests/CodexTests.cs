using AiBlogResearch.Review;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace LocalReview.Tests;

public sealed class CodexTests : ReviewProviderContract
{
    protected override string Id => "codex";
    protected override string DisplayName => "Codex";
    protected override void Register(IServiceCollection services, Func<string, CancellationToken, Task<string>> reply)
    {
        services.AddSingleton<IReadOnlyFork>(new Stub(reply));
        services.AddCodexReview();
    }

    private sealed class Stub(Func<string, CancellationToken, Task<string>> reply) : IReadOnlyFork
    {
        public Task<string> AskAsync(string prompt, CancellationToken token) => reply(prompt, token);
    }

    [Fact]
    public async Task DisplaysAndRoutesAnotherProviderWithoutChangingHost()
    {
        var services = new ServiceCollection();
        services.AddTransient<ReviewCatalog>();
        Register(services, (_, _) => throw new InvalidOperationException());
        services.AddSingleton<IReviewProvider>(new Alternate());
        using var host = services.BuildServiceProvider();
        var catalog = host.GetRequiredService<ReviewCatalog>();
        Assert.Contains(("alternate", "My reviewer"), catalog.Choices);
        Assert.Equal("Alternate answer", await catalog.ReviewAsync("alternate", new("Question", ""), default));
        Assert.Throws<InvalidOperationException>(() => new ReviewCatalog([new Alternate(), new Alternate()]));
    }

    private sealed class Alternate : IReviewProvider
    {
        public string Id => "alternate";
        public string DisplayName => "My reviewer";
        public Task<string> ReviewAsync(ReviewRequest request, CancellationToken token) => Task.FromResult("Alternate answer");
    }

    private const string Start = """
        {"id":1,"result":{}}
        {"id":2,"result":{"config":{"plugins":{"sample":{}},"mcp_servers":{"remote":{}}}}}
        """;
    private const string Fork = """
        {"id":3,"result":{"thread":{"id":"child"},"approvalPolicy":"never","sandbox":{"type":"readOnly","networkAccess":false}}}
        """;
    private const string Answer = """
        {"id":4,"result":{"turn":{"id":"turn1"}}}
        {"method":"item/completed","params":{"threadId":"other","turnId":"turn1","item":{"type":"agentMessage","text":"unrelated"}}}
        {"method":"item/completed","params":{"threadId":"child","turnId":"turn1","item":{"type":"agentMessage","text":"review"}}}
        {"method":"turn/completed","params":{"threadId":"child","turn":{"id":"turn1","status":"completed"}}}
        """;

    [Theory]
    [InlineData("readOnly", "workspaceWrite")]
    [InlineData("false", "true")]
    [InlineData("never", "on-request")]
    [InlineData("child", "parent")]
    public async Task RejectsUnsafeForkBeforeSendingEvidence(string oldValue, string newValue)
    {
        using var output = new StringWriter();
        using var input = new StringReader(Start + "\n" + Fork.Replace(oldValue, newValue));
        await Assert.ThrowsAsync<InvalidOperationException>(() => CodexFork.Exchange(input, output, "parent", "sensitive", default));
        Assert.DoesNotContain("turn/start", output.ToString());
        Assert.DoesNotContain("sensitive", output.ToString());
    }

    [Fact]
    public async Task NeverReturnsAnAnswerFromAnInterruptedOrUnrelatedTurn()
    {
        var script = Start + "\n" + Fork + "\n" + Answer;
        var partial = script[..script.LastIndexOf('\n')];
        await Assert.ThrowsAsync<EndOfStreamException>(() =>
            CodexFork.Exchange(new StringReader(partial), TextWriter.Null, "parent", "question", default));
        var unrelated = script.Replace("\"turnId\":\"turn1\"", "\"turnId\":\"other\"");
        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            CodexFork.Exchange(new StringReader(unrelated), TextWriter.Null, "parent", "question", default));
    }

    [Fact]
    public async Task AcceptsOnlyTheCompletedForkAndRejectsToolRequests()
    {
        var script = Start + "\n" + Fork + "\n" + Answer;
        using var output = new StringWriter();
        Assert.Equal("review", await CodexFork.Exchange(new StringReader(script), output, "parent", "question", default));
        Assert.Contains("\"remote\":{\"enabled\":false}", output.ToString());
        Assert.Contains("\"ephemeral\":true", output.ToString());
        Assert.DoesNotContain("thread/resume", output.ToString());
        foreach (var bad in new[] {script.Replace("\"completed\"", "\"failed\""), Start + "\n{\"id\":77,\"method\":\"tool/call\"}"})
            await Assert.ThrowsAsync<InvalidOperationException>(() => CodexFork.Exchange(new StringReader(bad), TextWriter.Null, "parent", "question", default));
    }
}
