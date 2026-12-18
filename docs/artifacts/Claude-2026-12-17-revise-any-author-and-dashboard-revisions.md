# Stage review: revisions of any author's post, and revisions on the dashboard (2026-12-17)

## Why
Four published posts belong to the Copilot account and one to Admin, so `propose_revision` was refused for Claude ("written by someone else") and corrections needed manual copy and paste. And an open revision of an older post is hard to find in the paged posts grid.

## What changed
```mermaid
flowchart LR
  C[Claude: propose_revision any published post] --> V[hidden draft copy, author Claude, RevisionOf original]
  V --> D[Dashboard: Revisions to apply or discard, count and list]
  D --> A[Administrator opens the revision]
  A --> P[Apply: original gets the changes, keeps its author]
  A --> X[Discard: nothing changes]
```

- **Revise rule (Foundation):** `ContentAuthoring.ProposeRevisionAsync` accepts a PUBLISHED post by any author. Unchanged: a draft is refused (someone else's draft stays untouchable), a visual-editor (HTML) post is refused, the slug never changes, nothing publishes. New guard: if another author already has an open revision of that post the call is refused (one open revision per post, so authors cannot overwrite each other). The same author asking again updates their own revision. `update_draft_post`, comments and conversation stay own-posts-only (tested).
- **Dashboard:** `DashboardModel` gains `RevisionsWaiting` (complete count) and `RevisionList` (up to 20, sorted by the original post's title, each with the original's title or an empty title when that post is gone). Shown only with the posts-read right. The admin Dashboard shows a "Revisions to apply or discard" row under Waiting for you and a card listing them, each linking to the revision itself, wherever the original sits in the paging.

## Risk and how it is bounded
The widening is "propose", not "change": an administrator applies or discards every revision, the original is untouched until then, and the revision records Claude as its author. The apply step is the existing admin action.

## Verified
Foundation: full suite, 0 failures (new tests: revision of another author's post then apply keeps its author, foreign drafts refused, blocked by another author's open revision, update and comments still own-only). App: full solution 0 failures; admin Angular specs 204 pass; production Angular build OK. Not verified: the live site (needs the deploy: the API manually, the Angular client on merge).
