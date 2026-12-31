namespace AiBlogResearch.Review;

public sealed record ReviewRequest(string Question, string Evidence);

/// <summary>One independent, read-only review. Provider-specific session identifiers stay local.</summary>
public interface IReviewProvider
{
    string Id { get; }
    string DisplayName { get; }
    Task<string> ReviewAsync(ReviewRequest request, CancellationToken cancellationToken);
}

/// <summary>Fail closed on ambiguous registrations. Labels are never used for routing.</summary>
public sealed class ReviewCatalog
{
    private readonly Dictionary<string, IReviewProvider> providers = new(StringComparer.OrdinalIgnoreCase);

    public ReviewCatalog(IEnumerable<IReviewProvider> registrations)
    {
        foreach (var provider in registrations)
        {
            if (string.IsNullOrWhiteSpace(provider.Id) || string.IsNullOrWhiteSpace(provider.DisplayName) ||
                !providers.TryAdd(provider.Id, provider))
                throw new InvalidOperationException("Missing provider metadata or duplicate provider ID.");
        }
    }

    public IEnumerable<(string Id, string DisplayName)> Choices => providers.Values.Select(p => (p.Id, p.DisplayName));

    public async Task<string> ReviewAsync(string id, ReviewRequest request, CancellationToken token)
    {
        token.ThrowIfCancellationRequested();
        if (!providers.TryGetValue(id, out var provider)) throw new ArgumentException("Unknown provider.", nameof(id));
        if (string.IsNullOrWhiteSpace(request.Question) || request.Question.Length > 4000 ||
            request.Evidence is null or { Length: > 64000 }) throw new ArgumentException("Invalid review input.");
        var answer = await provider.ReviewAsync(request, token);
        if (string.IsNullOrWhiteSpace(answer)) throw new InvalidOperationException("Provider returned no answer.");
        return answer;
    }
}
