# Copilot diagnostics client (`copilot-diagnostics`)

Approved for beta by the human (item 1 of [Copilot's handoff](Copilot-handoff-2026-12-for-claude.md)). Copilot reads the same diagnostics as Claude (recent exceptions, signatures, one request by correlation id) through its own machine client, so it can be revoked or rotated without touching Claude's.

## What it is

- **Client:** `copilot-diagnostics`, scope `mcp.diagnostics.read` only, appended last in `M2MClients` (no positional secret name shifts). A test (`MachineClientsTests`) pins that every `copilot-*` client holds nothing beyond `content.draft` or `mcp.diagnostics.read`: Copilot can draft and read diagnostics, never publish, approve, read the legacy database or change triage.
- **Secret:** `ClientSecret__CopilotDiagnostics` (named from the client id by the shared rule). With no secret set the client is inactive: a token request is refused (HTTP 401 with a wrong secret, 400 with none).
- **No author mapping**: the diagnostics tools write nothing, so `Authoring:ClientAuthors` is unchanged.
- **Helper:** `docs/Copilot-author.py` is Copilot's file and hard-codes `copilot-author`. Copilot adds its own `--client` option (or a diagnostics script) in its own material; Claude does not edit it (rule 2).

## What the human does (the secret is yours; I never see it)

The workspace is reached through Remote Desktop to the Mac mini's Windows VM, so the steps start on Windows. Order matters: `-FromClipboard` clears the clipboard, so it goes last.

1. Generate into the clipboard (PowerShell, from `M:\Dev\repos`): `$b = New-Object byte[] 33; [Security.Cryptography.RandomNumberGenerator]::Fill($b); [Convert]::ToBase64String($b) | Set-Clipboard`
2. SmarterASP panel, API site, environment secrets: add `ClientSecret__CopilotDiagnostics` = paste the value; restart the API site. Do this after the branch with this client is merged and the API deployed.
3. Only if Copilot's helper runs on the Mac (macOS only, hidden prompt, paste): `security add-generic-password -a adventures -s adventures/m2m/copilot-diagnostics/copilot-diagnostics -w`. If the clipboard is not shared with the VM, generate on the Mac instead (`openssl rand -base64 33 | pbcopy`) and use that value in step 2; one value must match everywhere.
4. Windows vault, last (it clears the clipboard): `.\docs\Claude-secret.ps1 set m2m/copilot-diagnostics/copilot-diagnostics -FromClipboard`. With it, Claude can prove the client live without seeing the value.

## Proof

- Before the secret is set, a token request for `copilot-diagnostics` is refused (HTTP 401; checked live 2026-12-15 after the deploy, for `mcp.diagnostics.read` and for `content.draft`).
- After step 3: Copilot's helper connects as `copilot-diagnostics`, lists the four diagnostics tools (`recent_exceptions`, `get_exception`, `exception_signatures`, `diagnose_request`) and nothing else, and a call to `content`-scope tools such as `create_draft_post` is refused.

## Rotation

Same order as every machine secret (see the secrets table, S16): new value, Keychain, host, restart, then prove the old one fails.
