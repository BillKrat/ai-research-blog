See [AGENTS.md](../AGENTS.md) for the shared project notes.

## Session startup: "let's code"

When the user says "let's code" (ignoring case and apostrophe style), open and follow the [Evolution startup instructions](../../../Evolution-Engineering/AGENTS.md) before asking what to work on. If the client cannot access that file, say so.

If a Visual Studio chat misses the shortcut, start a new chat and verify that this file appears in the response's References. If it does not, enable loading `.github/copilot-instructions.md` under Tools > Options > GitHub > Copilot > Copilot Chat. To invoke startup explicitly, select `/lets-code` or attach [the startup prompt](prompts/lets-code.prompt.md) with `#prompt:`.
