# Decision (proposed, 2026-12-15): one tool standard, Microsoft's `AIFunction`

Asked by the human: three ways to declare a tool exist (`IAppTool`, `IMcpOnlyTool`, and the separate corpus-cli project). Consolidate to one standard that is Microsoft's, not ours, so every project adopts it the same way. Status: proposed; the migration waits for the human's review of this file.

## Decision

The tool type is **`Microsoft.Extensions.AI.AIFunction`** (package `Microsoft.Extensions.AI.Abstractions`, MIT, copyright Microsoft; verified in the local NuGet cache, versions 9.x to 10.11.0). It carries `Name`, `Description`, `JsonSchema` and an `AdditionalProperties` bag, and runs through `InvokeAsync(AIFunctionArguments, CancellationToken)`. The official MCP C# SDK (`ModelContextProtocol`, Apache-2.0) is built on it, so an `AIFunction` becomes an MCP tool and back without our code.

This is a published, licensed standard, not a public-domain one: Microsoft holds the copyright and the MIT licence lets anyone depend on it with the notice kept. Both projects depend on the package, neither on the other's code.

## Rules of the standard

1. **A tool is an `AIFunction`.** Create it with `AIFunctionFactory.Create` (a method plus options) or a small subclass; never a project-specific tool interface.
2. **Metadata rides in `AdditionalProperties`**, with these keys: `scope` (the right a caller needs; a tool with none is refused at registration), `pluginKeys` (the plug-ins that switch it on; empty means always), `readOnly` (true for a tool that cannot write), and for an API-forwarding tool `http.method` and `http.path`.
3. **Errors are results, not exceptions.** MCP models a failure as a result with `isError`, SDKs turn a thrown exception into a generic error, and corpus-cli already works this way. A tool returns the text the model reads plus an error flag. A business failure (bad input, not found, refused) carries a safe message; an unexpected fault is logged by the host and answered without detail. Each project keeps its own small result record; the MCP edge maps it to `CallToolResult` (the SDK's type). No exception type is shared between projects.
4. **Registration is explicit.** One `AddXxx(...)` per module, no assembly scanning, duplicate names and missing scopes refused at start-up (the guard the two registries have today).
5. **Selection is ours, not the standard's.** `CanHandle`, the guessers and the selector stay in Foundation as a layer over `AIFunction`; nothing about them is required of other projects.

## Mapping from today (Foundation, ai-research-blog)

| Today | After |
|---|---|
| `IAppTool` / `AppTool` (data: scope, method, path, plug-ins) | `ApiForwardingFunction : AIFunction`; scope, plug-in keys, method and path become `AdditionalProperties`. The manifest endpoint (`GET /api/tools`) lists the same fields. |
| `IMcpOnlyTool` / `McpOnlyToolRegistry` / `IMcpOnlyToolSource` | An `AIFunction` with an in-process handler; the registry becomes one `ToolCatalog` over `AIFunction`. The read-only guard tests are kept (the research tools must still be built only from the legacy reader). |
| `ToolCatalog`, `Available(scopes, plugins)` | Same filter, reading the keys above. |
| `McpController`, `ApiForwardingClient` | One call path for every tool: the gateway looks the function up and invokes it. |
| corpus-cli `*Tool` classes (`McpServerTool.Create`, `ToolReply`) | Already close: the same functions built with `AIFunctionFactory`. Done by Copilot in its own repository from the handoff, never by copying Foundation code. |

## Migration order (each stage one verified commit, suites green, stage review)

1. Add the package and the keys (`ToolKeys`), `ToolOutcome`, an `AIFunction`-based catalog next to the old one; guard tests for scope, duplicate names, read-only.
2. Move the diagnostics, authoring, language and collaboration tools (the API-forwarding set).
3. Move the legacy research tools (in-process set); delete `IMcpOnlyTool` and its registry.
4. Delete `IAppTool` and `AppTool`; update the manifest, the inventory doc and the contract tests; deploy and run `Claude-verify.ps1`.
5. Corpus tools join as one adapter in Foundation, only after Copilot's corpus-cli change lands and with the MIT notice for its code.

Update 2026-12-15: stages 1 and 2 are built; `IAppTool` was deleted in stage 2 (every caller moved together), and `IMcpOnlyTool` in stage 3 (research tools are `InProcessFunction`s), so stage 4 reduces to the inventory doc and the deploy check.

## Isolation (human requirement)

corpus-cli is an MIT project written by Copilot with its own context; nothing from Foundation or this app enters it, and its guardrails keep that clean-room rule. Claude is the reviewer with the overall context and carries the separation: the handoff for corpus-cli cites only Microsoft's package and the MCP SDK. Foundation may take MIT code from corpus-cli (permitted, notice kept); the reverse is not done.

## Open

- The exact `AdditionalProperties` key spelling is confirmed at the first build.
- Whether `ToolOutcome` lives in `Adventures.Tools` or in the MCP gateway project (leaning gateway: the standard is about the function, the outcome is about the MCP edge).
