using Adventures.Blog.WebApi;
using Xunit;

namespace AiBlogResearch.WebApi.Tests;

public class DashboardSummaryTests
{
    private static ContentRow Row(string id, string title, bool published, bool revision = false, string? revisionOf = null) => new(id, title, published, revision, revisionOf);

    [Fact]
    public void Counts_published_and_draft_posts_and_pages_separately()
    {
        var summary = DashboardSummary.Build(
            [Row("p1", "One", true), Row("p2", "Two", false), Row("p3", "Three", true)],
            [Row("g1", "About", true), Row("g2", "Soon", false)],
            exceptions: 2, collaborationWaiting: 1, commentsPending: 4);

        Assert.Equal(2, summary.PublishedPosts);
        Assert.Equal(1, summary.DraftPosts);
        Assert.Equal(1, summary.PublishedPages);
        Assert.Equal(1, summary.DraftPages);
        Assert.Equal(2, summary.Exceptions);
        Assert.Equal(1, summary.CollaborationWaiting);
        Assert.Equal(4, summary.CommentsPending);
    }

    [Fact]
    public void A_proposed_revision_is_not_a_post_of_its_own()
    {
        var summary = DashboardSummary.Build([Row("p1", "One", true), Row("r1", "One (revision)", false, revision: true)], [], 0, 0, 0);

        Assert.Equal(1, summary.PublishedPosts);
        Assert.Equal(0, summary.DraftPosts);
        Assert.Empty(summary.DraftPostList);
    }

    [Fact]
    public void Draft_lists_hold_the_drafts_only_capped_at_the_limit()
    {
        var drafts = Enumerable.Range(1, 12).Select(n => Row($"d{n}", $"Draft {n}", false)).ToList();
        var summary = DashboardSummary.Build([Row("p1", "Live", true), .. drafts], drafts, 0, 0, 0);

        Assert.Equal(DashboardSummary.ListLimit, summary.DraftPostList.Count);
        Assert.All(summary.DraftPostList, item => Assert.StartsWith("Draft", item.Title));
        Assert.Equal(DashboardSummary.ListLimit, summary.DraftPageList.Count);
    }

    [Fact]
    public void Open_revisions_are_listed_with_the_title_of_the_post_they_revise_however_old_that_post_is()
    {
        var posts = new List<ContentRow> { Row("old", "A post from long ago", true), Row("r1", "A post from long ago", false, revision: true, revisionOf: "old") };
        posts.AddRange(Enumerable.Range(1, 300).Select(n => Row($"p{n}", $"Newer {n}", true)));   // enough posts that the original would be several pages away

        var summary = DashboardSummary.Build(posts, [], 0, 0, 0);

        Assert.Equal(1, summary.RevisionsWaiting);
        var revision = Assert.Single(summary.RevisionList);
        Assert.Equal("r1", revision.Id);
        Assert.Equal("old", revision.OriginalId);
        Assert.Equal("A post from long ago", revision.OriginalTitle);
        Assert.Equal(301, summary.PublishedPosts);            // a revision is still not a post of its own
    }

    [Fact]
    public void A_revision_whose_original_is_missing_is_still_listed_so_that_it_can_be_discarded()
    {
        var summary = DashboardSummary.Build([Row("r1", "Orphan", false, revision: true, revisionOf: "gone")], [], 0, 0, 0);

        var revision = Assert.Single(summary.RevisionList);
        Assert.Equal("gone", revision.OriginalId);
        Assert.Equal(string.Empty, revision.OriginalTitle);
    }

    [Fact]
    public void The_revision_list_is_capped_but_the_count_is_complete()
    {
        var rows = Enumerable.Range(1, 30).SelectMany(n => new[] { Row($"o{n}", $"Post {n}", true), Row($"r{n}", $"Post {n}", false, true, $"o{n}") }).ToList();

        var summary = DashboardSummary.Build(rows, [], 0, 0, 0);

        Assert.Equal(30, summary.RevisionsWaiting);
        Assert.Equal(DashboardSummary.RevisionListLimit, summary.RevisionList.Count);
    }
}
