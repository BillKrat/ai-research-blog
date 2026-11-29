# Stage review: the first screen (2026-11-29)

## Why

A visitor saw a stand-in site name that the real one then replaced, watched the page arrive piece by piece, and the browser made many
calls to the API. One anonymous load measured on the live site before the change: 15 API reads (4 of them repeats), most answered at
1.3 to 1.4 s after navigation, the front page's last call at 1.96 s and the right widget zone at 2.6 s.

## What was built

```mermaid
sequenceDiagram
  participant B as Browser
  participant W as Web site
  participant A as API
  participant D as Store
  B->>W: page and built files (hashed files kept a year)
  B->>A: GET /api/public/startup (no custom header, so no preflight)
  A->>D: only what is not remembered
  A-->>B: the answers of 11 routes, keyed by route
  Note over B: first draw: name, menu, page and widgets together
  B->>A: later screens ask their own routes, as before
```

| Piece | Where |
|---|---|
| `GET /api/public/startup`: each feature registers its part beside its controller (`AddStartupSection`) | Foundation: `Adventures.WebApi/Site/Startup.cs`, `Adventures.Blog.WebApi` |
| Public posts and pages, and a visitor's whole start-up answer, remembered per tenant for up to 5 minutes, forgotten on any write through the API | `PublicContentCache`, `UsePublicContentInvalidation` |
| Client asks once before the first draw (waits at most 2.5 s) and answers the first screen's reads from it for 10 s | `StartupService`, `startupInterceptor` |
| No stand-in name: the name this browser last saw, else none | `SiteService`, empty `<title>` |
| No custom header on a visitor's read; preflights kept two hours | correlation interceptor, `TenantCorsPolicyProvider` |
| Built files with a hash in their name kept for a year | client `web.config` outbound rule |
| Menu and front page no longer ask twice | `SiteNav`, `PublicContentService.home()` |

## Decisions I took

- **The routes stay.** The start-up answer stands in for them; an older API, an address with no site or any failure falls back to them.
- **A part that cannot be read is left out** and logged; the page then asks its route, where the failure is recorded as usual.
- **Only a visitor's view is remembered.** A view with drafts is always read from the store. The cache key is the key the store separates
  tenants by. A write refused with 401, 403 or 429 does not empty the cache.
- **A change made by another program** (a script, a local run on the same store) shows within five minutes; Maintenance > Clear cache
  shows it at once.
- **Found on the live site after the first deploy:** the start-up call took 0.5 to 3 s, because its parts are read one after another
  and only posts and pages were remembered. The whole visitor answer is now remembered too, and the lifetime went from 1 to 5 minutes.
  A first visit after that time still pays the full reads.
- **A visitor's failed read has no browser-made correlation id.** The API still mints one and returns it.

## Verified

- Every .NET test of the solution and every client test passes; the new tests failed first, except the host tests, written after the
  server code. A host test compares each part of the answer with its own route, for a visitor and an administrator, and across tenants.
- IIS Express with URL Rewrite and compression: built files carry the one-year header (200 and 304), other files stay revalidated, a
  missing built file is a 404 that is not kept.
- Local one-site run in a browser: one start-up call plus the post list, no console errors, an admin address leads to sign-in.

## Not verified

- Signed-in screens in a browser.
- A split-site local run (the preflight behaviour is checked on the deployed sites).

## Not done (after beta)

The API serving the client and filling in the page on the server (single-site mode): a correct title in the first byte, and titles for
link previews. Server rendering with Node, or a Blazor presentation layer, is not planned.
