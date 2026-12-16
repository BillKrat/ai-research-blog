# Stage review: tool standard, stage 3 (2026-12-15)

Decision: [Claude-decision-2026-12-tool-standard.md](../Claude-decision-2026-12-tool-standard.md); earlier: [stage 1](Claude-2026-12-15-tool-standard-stage1.md), [stage 2](Claude-2026-12-15-tool-standard-stage2.md). Branch `claude-session-2026-12-15` in `Adventures.Foundation` and this repo. Nothing merged, pushed or deployed.

## What was built

- `IMcpOnlyTool`, `IMcpOnlyToolSource` and `McpOnlyToolRegistry` are gone. The legacy research tools are `InProcessFunction`s: Microsoft `AIFunction`s that run in the MCP server's process, read-only by contract, scope required (`blogai.read`).
- The research module registers one `AIFunction` per catalogue query plus the rows tool; the gateway builds one `ToolCatalog` from every registered function (refuses no scope and duplicate names, as before).
- `McpController` lists and invokes research tools and the API's tools the same way, through `AIFunction.InvokeAsync`; the only difference left is where the function runs (here, or forwarded to the API). `McpToolOutcome` is the one result record; `ToolArguments` converts arguments for both kinds.
- The read-only guards are kept and moved to the new base type: a research tool can be built only from the legacy reader and its query, the reader has no write method, the project references no store project, a tool with no scope or a taken name is refused.

```mermaid
flowchart LR
  AIF[Microsoft AIFunction] --> IP[InProcessFunction<br/>research, read-only]
  AIF --> AF[ApiForwardingFunction<br/>API's tools]
  IP --> GW[McpController<br/>one InvokeAsync path]
  AF --> GW
  IP -.guards.-> RD[legacy reader only]
  AF --> API[API: caller token, API decides]
```

## Verified

All 28 Foundation test projects and the full `AiBlogResearch.slnx` run: 0 failures. Tests were edited to the new shape first and failed to build until the types existed; one new test pins `InProcessFunction` (runs in process, scope, read-only, schema).

## Not verified

No deploy and no live MCP call. The wire format of `tools/list` and `tools/call` is unchanged by design but proven only by the existing gateway tests (`McpServer.WebApi.Tests`, 92).

## Next

Deploy check (human's word): Foundation then app merged, API and MCP deployed, then `Claude-author.ps1 tools` and `Claude-diagnose.ps1`, `Claude-verify.ps1`. Then the corpus adapter (stage 5) after Copilot's change, and the Copilot parity work (`copilot-diagnostics`).
