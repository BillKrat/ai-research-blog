# Stage review: tool standard, stage 1 (2026-12-15)

Decision: [Claude-decision-2026-12-tool-standard.md](../Claude-decision-2026-12-tool-standard.md). Branch `claude-session-2026-12-15` in `Adventures.Foundation` (commit "tool standard stage 1") and in this repo (decision, handoff, condensed `AGENTS.md`). Nothing merged, deployed or pushed.

## What was built

- `Adventures.Tools` now references `Microsoft.Extensions.AI.Abstractions` 10.11.0 (MIT, copyright Microsoft).
- `AppTool` **is** an `AIFunction` (it still implements `IAppTool`, so no caller changed). Scope, plug-in keys, read-only (true for GET) and the route ride in `AdditionalProperties` under `ToolKeys`.
- `ToolFunctionExtensions` (`RequiredScope`, `PluginKeys`, `IsReadOnly`) read those keys from any tool, so a function made with Microsoft's `AIFunctionFactory` works the same.
- `FunctionCatalog` is the future catalog over `AIFunction`: scope and plug-in filter, refuses a tool with no scope and a duplicate name.
- An API-forwarding tool refuses `InvokeAsync` (the gateway forwards it): a test says so.

```mermaid
flowchart LR
  MS[Microsoft AIFunction<br/>MIT standard] --> AT[AppTool<br/>API-forwarding]
  MS --> FF[AIFunctionFactory tool<br/>in-process, later stages]
  AT --> FC[FunctionCatalog<br/>scope + plug-in filter]
  FF --> FC
  AT -. still implements .-> IA[IAppTool<br/>removed in stage 4]
  FC --> GW[MCP gateway<br/>one call path, stages 2-3]
```

## Verified

Full `Adventures.Foundation.slnx` test run: every project passed, 0 failures (`Adventures.Tools.Tests` 28, 9 of them new). Tests were written before the implementation, but I did not run them red first (the file could not compile without the types); I say so rather than claim a red-green cycle.

## Not verified

No deploy, no live check, the gateway and manifest do not use `FunctionCatalog` yet (stages 2 to 4). Key spellings are exercised only by these tests.

## For the human

Nothing to test in a browser yet. Say "next" and I move the API-forwarding tool modules (stage 2), or reorder.
