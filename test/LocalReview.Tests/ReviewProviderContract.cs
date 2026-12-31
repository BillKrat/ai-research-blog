using AiBlogResearch.Review;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace LocalReview.Tests;

// Link this file into a provider's xUnit project. Register the real adapter with a deterministic test backend.
public abstract class ReviewProviderContract
{
    protected abstract string Id { get; }
    protected abstract string DisplayName { get; }
    protected abstract void Register(IServiceCollection services, Func<string, CancellationToken, Task<string>> reply);
    private static readonly ReviewRequest Input = new("Why this change?", "Example.cs:7");

    private ServiceProvider Host(Func<string, CancellationToken, Task<string>> reply)
    {
        var services = new ServiceCollection();
        services.AddTransient<ReviewCatalog>();
        Register(services, reply);
        return services.BuildServiceProvider(new ServiceProviderOptions { ValidateScopes = true, ValidateOnBuild = true });
    }

    [Fact]
    public async Task ResolvesByIdAndForwardsQuestionEvidenceAndAnswer()
    {
        using var host = Host((text, _) =>
        {
            Assert.Contains(Input.Question, text);
            Assert.Contains(Input.Evidence, text);
            return Task.FromResult("Example answer");
        });
        var catalog = host.GetRequiredService<ReviewCatalog>();
        Assert.Contains((Id, DisplayName), catalog.Choices);
        Assert.Equal("Example answer", await catalog.ReviewAsync(Id, Input, default));
    }

    [Fact]
    public async Task SeparateRequestsDoNotAccumulateEvidence()
    {
        var prompts = new List<string>();
        using var host = Host((text, _) => { prompts.Add(text); return Task.FromResult("Reviewed"); });
        var catalog = host.GetRequiredService<ReviewCatalog>();
        await catalog.ReviewAsync(Id, Input, default);
        await catalog.ReviewAsync(Id, new("Check the new revision", "Other.cs:14"), default);
        Assert.Equal(2, prompts.Count);
        Assert.DoesNotContain(Input.Evidence, prompts[1]);
        Assert.Contains("Other.cs:14", prompts[1]);
    }

    [Fact]
    public async Task RespectsCancellationBeforeAndDuringWork()
    {
        using var source = new CancellationTokenSource();
        var calls = 0;
        using var host = Host((_, token) =>
        {
            calls++;
            source.Cancel();
            token.ThrowIfCancellationRequested();
            return Task.FromResult("Too late");
        });
        var catalog = host.GetRequiredService<ReviewCatalog>();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => catalog.ReviewAsync(Id, Input, source.Token));
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => catalog.ReviewAsync(Id, Input, source.Token));
        Assert.Equal(1, calls);
    }

    [Fact]
    public async Task NeverReportsEmptyOrFailedReviewsAsAnswers()
    {
        using var empty = Host((_, _) => Task.FromResult("  "));
        using var failed = Host((_, _) => throw new IOException("Unavailable"));
        foreach (var host in new[] { empty, failed })
        {
            var catalog = host.GetRequiredService<ReviewCatalog>();
            await Assert.ThrowsAnyAsync<Exception>(() => catalog.ReviewAsync(Id, Input, default));
        }
    }

    [Fact]
    public async Task RejectsUnknownProviderAndInvalidInputBeforeCallingBackend()
    {
        int calls = 0;
        using var host = Host((_, _) => { calls++; return Task.FromResult("unexpected"); });
        var catalog = host.GetRequiredService<ReviewCatalog>();
        await Assert.ThrowsAsync<ArgumentException>(() => catalog.ReviewAsync("", Input, default));
        await Assert.ThrowsAsync<ArgumentException>(() => catalog.ReviewAsync(Id, Input with { Question = " " }, default));
        await Assert.ThrowsAsync<ArgumentException>(() => catalog.ReviewAsync(Id, Input with { Evidence = new string('x', 64001) }, default));
        Assert.Equal(0, calls);
    }
}
