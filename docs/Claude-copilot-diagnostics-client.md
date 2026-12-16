# Copilot diagnostics client (`copilot-diagnostics`)

Approved for beta by the human (item 1 of [Copilot's handoff](Copilot-handoff-2026-12-for-claude.md)). Copilot reads the same diagnostics as Claude (recent exceptions, signatures, one request by correlation id) through its own machine client, so it can be revoked or rotated without touching Claude's.

## What it is

- **Client:** `copilot-diagnostics`, scope `mcp.diagnostics.read` only, appended last in `M2MClients` (no positional secret name shifts). A test (`MachineClientsTests`) pins that every `copilot-*` client holds nothing beyond `content.draft` or `mcp.diagnostics.read`: Copilot can draft and read diagnostics, never publish, approve, read the legacy database or change triage.
- **Secret:** `ClientSecret__CopilotDiagnostics` (named from the client id by the shared rule). With no secret set the client is inactive: the token request answers HTTP 400.
- **No author mapping**: the diagnostics tools write nothing, so `Authoring:ClientAuthors` is unchanged.
- **Helper:** `docs/Copilot-author.py` is Copilot's file and hard-codes `copilot-author`. Copilot adds its own `--client` option (or a diagnostics script) in its own material; Claude does not edit it (rule 2).

## What the human does (the secret is yours; I never see it)

On the Mac, in one go (the generated value goes to the clipboard, never the screen):

1. Generate and copy: `openssl rand -base64 33 | pbcopy`
2. Keychain, hidden prompt, paste the value: `security add-generic-password -a adventures -s adventures/m2m/copilot-diagnostics/copilot-diagnostics -w`
3. SmarterASP panel, API site, environment secrets: add `ClientSecret__CopilotDiagnostics` = paste the same value; restart the API site. (Do this after the branch with this client is merged and the API deployed; before that the secret has nothing to unlock.)
4. Clear the clipboard: `pbcopy < /dev/null`

## Proof

- Before the secret is set, a token request for `copilot-diagnostics` answers 400 (inactive). Claude checks this after the deploy without any secret.
- After step 3: Copilot's helper connects as `copilot-diagnostics`, lists the four diagnostics tools (`recent_exceptions`, `get_exception`, `exception_signatures`, `diagnose_request`) and nothing else, and a call to `content`-scope tools such as `create_draft_post` is refused.

## Rotation

Same order as every machine secret (see the secrets table, S16): new value, Keychain, host, restart, then prove the old one fails.
