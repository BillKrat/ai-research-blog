# Stage review: find_post_by_slug (2026-12-17)

## Why
Creating a draft was refused with "the address is already used by <title>", but the authoring account could not see the holder: `list_my_posts` shows only its own posts, and the author script truncated the message. Five repo posts were blocked for a long stretch because of it. A black box in development and production.

## What was built
A read-only way to ask "who holds this address?", by any author in any state, metadata only.

```mermaid
flowchart LR
  T[MCP tool find_post_by_slug] --> A[GET api/author/posts/by-slug/slug]
  A --> C[IContentAuthoring.FindBySlugAsync]
  C --> L[the same post list the address check reads]
  L --> R[id, title, state, date, mine, author, revisionOf]
```

- Foundation `bdc020d`: `SlugHolder` record, `FindBySlugAsync`, controller route, tool. Same `content.draft` scope; no new right. Blank or over 200 characters is refused (409 like every authoring refusal); no holder is an empty list.
- It compares like the address check: case-insensitive, surrounding spaces ignored. It reads the same list, so it explains exactly what the check refuses.
- This repo: three tests that count or fake the tool list were updated (`McpControllerTests` two, `ToolManifestGuardTests` 32 to 33, the dashboard fake). The existing guard that every tool maps to a real route passes for it.
- `docs/Claude-author.ps1` (workspace root): `-Action slug -Slug <address>`.

## Verified
Foundation: full suite, 0 failures. This repo: full solution, 0 failures. Not verified: a run against the live site (needs the deploy) and a full local AppHost run (the host tests use the in-memory store and the real routes).

## Disclosure choices to review
- It returns other authors' titles, state and author user name, but never content or conversation. The refusal message already revealed the title.
- Pages have the same blind spot (`create_draft_page` refused for an address another page holds). Not built; the same pattern fits `find_page_by_slug`.
