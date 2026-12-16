# Stage review: author friction fixes and Copilot parity (2026-12-15)

Branch `claude-session-2026-12-17` in `Adventures.Foundation` and `ai-research-blog` (committed, not pushed, not merged, not deployed).

## What the human reported

Writing posts as Copilot (a draft-only Author) forced a switch to the admin account: missing categories or tags could not be added, the tag form made adding several awkward, and the post page showed fewer controls than the admin page.

## What was built

| Report | Cause | Change |
|---|---|---|
| Cannot add a missing category or tag | Only `taxonomy.manage` could create one, and Author does not hold it | New right `taxonomy.add` (manage implies it). The tags and categories controllers need `add` to create and `manage` to change or delete. The post form shows an add box under Tags and Categories (only with add or manage): it creates the term, offers it and ticks it without leaving the post; an existing name is ticked, never duplicated; a refusal is shown |
| Add, save, backspace, add again | After saving a new tag the screen moved to that tag's own edit form, still holding its name | After saving a new tag or category the form stays blank with "Added X", so several can be typed in a row |
| Post page lacked Edit and Delete | The buttons needed `posts.edit.any` and `posts.delete.any`; Author holds the `.own` rights | `GET /api/posts/by-slug/{slug}` also answers `canEdit` and `canDelete` using the same own-versus-any rule the change itself applies; the reader shows the buttons accordingly |
| Copilot parity 2 | Exception tools returned everything | `recent_exceptions` and `exception_signatures` take `since`, `type`, `status` (New, Acknowledged, Fixed, Regressed or `unresolved`); `max` caps the narrowed answer |
| Copilot parity 3 | No status answer | New tool `service_status`: version, server time, unresolved kinds, exceptions in 24 hours, latest exception time |
| Copilot parity 1 | No way to read existing content | New scope `content.read`, `ContentReadController` (`api/content`, read-only, drafts included, by id or slug) and tools `list_posts`, `get_post`, `list_pages`, `get_page`; `copilot-author` now holds `content.draft` and `content.read` |

```mermaid
flowchart LR
  A[Author writes a post] --> B{Tag or category missing?}
  B -- add box, taxonomy.add --> C[POST /api/tags or /api/categories]
  C --> D[Term offered and ticked in the form]
  A --> E[Post page] --> F[GET posts by-slug: id, canEdit, canDelete]
  F --> G[Edit and Delete shown for own posts]
  H[Copilot tools] --> I[content.read: list_posts, get_post, list_pages, get_page]
  H --> J[mcp.diagnostics.read: filtered exceptions, service_status]
```

## Verified

Full Foundation solution and the whole app solution pass; Angular `core`, `entity-ui`, `blog-reader` and `admin` unit tests pass and `npm run build:libs` builds. New tests: right expansion, controller rights pin, four by-slug cases, add-box specs (creates and ticks, no duplicate, shows a refusal, absent without adders), admin host specs, tag-in-a-row spec, content-tools specs, nine exception filter and status tests, five content-read tests.

## Not verified

No browser run: the add box, the blank form after saving a tag and the post-page buttons are unit tested only. No live call of the new tools (they need the deploy). Behaviour of the by-slug answer on a real store (display names in the author field) is covered by a fake presenter only.

## What the human does

1. After deploy, on Admin > Roles add `taxonomy.add` to the Author role (data, not code; I do not change roles).
2. Check as Copilot: write a post, add a new tag and a new category from the form, open the post and use Edit and Delete.
3. Decide when to merge (Foundation first) and deploy.

## Open

Deploy state is not in the status answer (it lives in GitHub Actions). Copilot's own helper must learn the new tools by listing tools; no change to `Copilot-author.py` by me (rule 2).
