# Stage review: tool standard, stage 2 (2026-12-15)

Decision: [Claude-decision-2026-12-tool-standard.md](../Claude-decision-2026-12-tool-standard.md); stage 1: [review](Claude-2026-12-15-tool-standard-stage1.md). Branch `claude-session-2026-12-15` in `Adventures.Foundation` and in this repo. Nothing merged, pushed or deployed.

## What was built

- **`IAppTool` is gone** (it was planned for stage 4; every caller moved at once, so it went now). A tool is a Microsoft `AIFunction`; `AppTool` stays as the "declared API call" kind.
- **One `ToolCatalog`** over `AIFunction` (the stage 1 `FunctionCatalog`, renamed): scope and plug-in filter, refuses no scope and duplicate names.
- **Selection is ours and sits over the standard**: `IToolMatcher` (a tool may decide for itself) and `ToolMatcher` (the default grep and fuzzy match); `IToolSelector` and `IToolGuesser` take and return `AIFunction`.
- The four feature modules, the manifest endpoint (`GET /api/tools`, same JSON as before) and the plug-in rules read scope, plug-ins, method and route from `ToolKeys`.
- **The gateway's one call path**: `ApiForwardingFunction` (an `AIFunction`) builds the API request from the manifest entry and sends it with the caller's own token (carried in the invocation context, not held). `McpController` finds the entry, makes the function and invokes it; the 40 lines of inline request building are gone. Failures are `McpToolOutcome` results, never exceptions.
- The architecture record gained one edge, `Adventures.Mcp.WebApi -> Adventures.Tools` (the gateway now builds on the tool seam); the rule text says why.

```mermaid
flowchart LR
  MOD[Feature modules<br/>AppTool = AIFunction] --> CAT[ToolCatalog<br/>scope + plug-in filter]
  CAT --> MAN[GET /api/tools<br/>manifest, unchanged JSON]
  MAN --> GW[McpController]
  GW --> FN[ApiForwardingFunction<br/>AIFunction]
  FN --> API[API route<br/>caller token, API decides]
  RES[Research tools<br/>IMcpOnlyTool] -. stage 3 .-> GW
```

## Verified

Full `Adventures.Foundation.slnx` and full `AiBlogResearch.slnx` test runs: 0 failures. Six new tests for `ApiForwardingFunction` (placeholder escaping, token passed, POST body, missing argument, refusal, unreachable API) were written before the class; the first build failed for the missing type, as expected. The manifest guard in the host tests still holds (26 tools, every route real, every route guarded by its scope).

## Not verified

No deploy and no live MCP call yet: the contract is pinned by tests, not by a real client. I'd run `Claude-diagnose.ps1` and `Claude-author.ps1 tools` after deploy. Research tools still use `IMcpOnlyTool` (stage 3).

## Next

Stage 3: legacy research tools become in-process `AIFunction`s; `IMcpOnlyTool`, its registry and its source go; the gateway lists and calls everything from one list.
