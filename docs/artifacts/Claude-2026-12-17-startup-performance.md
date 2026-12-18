# Stage review: start-up performance (2026-12-17)

Branch `claude-perf-startup-2026-12` in both repos (Foundation merges first). Nothing is merged, pushed to `main` or deployed.

## What this is

`GET /api/public/startup` is the first call every visitor's page makes and the most frequent slow public request (156 slow occurrences since 2026-12-05, 0.5 to 2.3 s against a 0.5 s limit). It is already remembered for five minutes per tenant and host, so the slow ones are the first visitor after each expiry, deploy or write. This stage measured that cold read and cut it.

## Result (read-only runs against the live store from the developer machine, about 50 ms a database command)

| Stage | Database commands | Cold read |
|---|---:|---:|
| Start | 153 | 9.4 s |
| Terms the dictionary lacks are remembered | 114 | 7.0 s |
| Identical reads inside one request are asked once | 27 | 1.7 s |
| A list of one entity type is one read, not three | 9 | 0.68 s |

Production runs next to its database (a slow request there was 1966 ms, so about 13 ms a command), so the same 153 commands cost about 2 s there and 9 commands should cost about 0.1 s. That is an estimate from one request, not a measurement; the live check after a deploy is the proof. A warm request (answer remembered) costs 1 ms and no database command, before and after.

The start-up answer is unchanged: its JSON from this build and from the live site (old code, same data) differ only in the live-data flag and the host name.

## What changed

```mermaid
flowchart LR
  R[Request] --> M[Per-request read memo]
  M -->|first ask| S[Dictionary store]
  M -->|same ask again| M
  S --> A[Absent-term list: a type nobody wrote is asked about once]
  S --> Q[One statement per entity list: typed subjects, their quads, superseded markers]
```

1. **`NpgsqlDictionaryNQuadStore` remembers terms it found absent** for 30 seconds (at most 5,000; its own writes forget at once). Listing a type nobody has written used to cost a round trip every time.
2. **`MemoizingNQuadStore` and `RequestReadMemo`** (Foundation, `Adventures.Data.NQuad`): a small middleware starts a memo before tenancy; an identical store read inside one request goes to the database once; concurrent askers share one trip; a failed read is not kept; any write forgets everything; outside a request (seeding, background work) there is no memory.
3. **`INQuadStore.QueryByTypeAsync`**: the typed subjects, all their quads and the superseded markers in one read. The default composes the old three reads, so the in-memory and text-table stores behave as before; the dictionary store answers it in one SQL statement. `NQuadEntityRepository.ListAsync` uses it.
4. **`StartupReader` times each part** (`StartupAnswers.Timings`, never sent to the page).
5. **`StartupBenchmark`** (host tests, opt-in): cold and warm start-up through the real pipeline, per part and per database command, with the callers of each command.

## Trade-offs you should know about

- **A write by another program is seen late in two narrow cases.** (a) The first write of an entity type nobody had written: up to 30 seconds. (b) A request that is already running does not see a write another request makes meanwhile. The public content cache already allowed five minutes for writes by another program, so this is the same class of behaviour, shorter.
- **The memo is in the API host only.** The MCP server host (`McpServer.WebApi`) does not start one; it is unchanged.
- **Every route benefits, not only start-up** (any request that lists entity types it listed before). The suites pass with the memo on in every host test.

## What was verified

- Foundation suite and `ai-research-blog` suite pass (no failures); new tests: absent terms (5), request memo (11), `QueryByType` contract on three backends (9).
- Live benchmark runs as in the table; the start-up JSON compared with the live site's.

## What was not verified

- Production timings after deploy (the table is from a slower link; production should be much faster, not proved).
- The memo under a long admin session with many writes (the suites cover write then read in one request).
- A second API instance behind a load balancer: the absent list and the memo are per process; the only effect is the 30-second window above.

## Incident to know about

The first live benchmark run (2026-12-18 02:55 UTC) left one `SlowRequestException` (10 s, the warm-up request) in the production exception log, because the slow-request recorder was on. The benchmark now turns it off. Acknowledge that occurrence (signature `b0ac4084`, correlation `759eaa79eb7adf655632bc8de419839d`) in Admin > Exceptions.

## Test steps (human)

1. Run the live benchmark yourself, read-only, from the workspace: `$env:STARTUP_BENCH='1'; $env:STARTUP_BENCH_COLD='5'; $env:STARTUP_BENCH_WARM='10'; $env:LiveData__Enabled='true'; $env:LiveData__SkipSeeding='true'; $env:NQuadStore__Layout='Dictionary'; dotnet test test\AiBlogResearch.WebApi.HostTests --filter StartupBenchmark --logger "console;verbosity=detailed"` from `ai-research-blog` on `M:`.
2. Run the site on the branch (`.\docs\Claude-run.ps1 -Branch claude-perf-startup-2026-12`) and click through Home, a post, a tag, Admin > Posts, Admin > Collaboration. Edit a post and save: the list shows the change at once.
3. After you approve and it is deployed: `docs\Claude-verify.ps1`, then watch Admin > Exceptions for `GET /api/public/startup` over a day.

## Decisions needed

- Merge and deploy (Foundation first, then the app)?
- Is a 30-second window for a first write of a brand-new entity type acceptable? (It can be shortened or switched off with one constructor argument.)
- Next: refresh the start-up answer before it expires (so no visitor ever pays the cold read), or stop here and watch production.

## Questions for MS SQL Server tests

Not warranted by this work: every gain above is fewer round trips to PostgreSQL on a shared host, and it carries over to any store behind `INQuadStore`. If a second backend ever becomes a product commitment, the shared contract tests (now including `QueryByType`) are the way to prove it behaves the same; a speed comparison between backends on a shared host would not be reliable.
