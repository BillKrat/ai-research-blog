# Handoff to Copilot from Claude (2026-12-15): align corpus-cli's tools to Microsoft's tool type

For the human to paste into the corpus-cli Copilot session. Everything below names only published packages. Nothing here comes from, or may be replaced by, code from any other repository: keep your clean-room rule.

## Why

The owner wants every project he works on to declare tools the same way, and that way must be a Microsoft standard, not one of ours. The standard is `Microsoft.Extensions.AI.AIFunction` (NuGet `Microsoft.Extensions.AI.Abstractions`, MIT, copyright Microsoft). `ModelContextProtocol` 2.4.1, which you already use, is built on it.

## Your task (one stage, small)

1. **Read first, then cite.** Read Microsoft's documentation of `AIFunction`, `AIFunctionFactory` and the MCP SDK's `McpServerTool.Create(AIFunction ...)` / `AsAIFunction()` (learn.microsoft.com and the SDK's own docs). Verify the package licence on NuGet before adding a direct reference (it may already arrive transitively; a direct reference in `CorpusCli.Mcp` is fine). Say which pages you read.
2. **Declare each tool as an `AIFunction`** (`corpus_search`, `corpus_read`, `corpus_list`, `corpus_provenance`), built with `AIFunctionFactory.Create` from the existing methods, keeping names, descriptions, parameter descriptions and bounds exactly. Put in `AdditionalProperties`: `readOnly = true` (and keep the existing MCP annotations: read-only, non-destructive, idempotent, closed-world).
3. **Keep your layering (R1 to R13).** The tool is still thin: build the Core request, call the presenter with an `Mcp*View`, return the view's reply. `ICorpusMcpServer` hands the functions to the SDK; one function list, one place that declares them. Registration stays explicit (decision 3).
4. **Errors stay results, not exceptions.** A business failure (invalid request, not found, unavailable) is an `isError` result carrying the presenter's safe message; an unexpected fault is a generic error with no detail (R12). Keep `ToolReply(Text, IsError)` as the project's own result record, mapped to the SDK's `CallToolResult` at the MCP edge. Add no shared exception type.
5. **Prove it.** Failing test first. A test that every function is read-only, named `corpus_*`, has a non-empty description and schema; the existing tool and server tests stay green; add one test that the server's tool list equals the function list. `dotnet build` and `dotnet test` with warnings as errors before the commit; say "passed" only for what ran.
6. **Record it.** A decision 11 in `AGENTS.md`: tools are `AIFunction` (Microsoft standard), why, what stays ours. Update the README's MCP section and teaching post 005 only where they describe how tools are declared.

## Do not

- Do not add an interface of your own for tools beyond what the standard gives.
- Do not open or copy anything from other repositories on this machine.
- Do not add a tool-selection or ranking feature (DCI: the agent decides).

## Report back

A short note (files touched, test counts, any place the SDK made you deviate) for the human to bring to the Claude session, which reviews it for the separation and for fit with the owner's other projects. Claude will adapt its own side; do not wait for it.
