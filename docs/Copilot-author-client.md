# Copilot as an author (copilot-author client)

Copilot writes blog drafts through the same MCP authoring tools as Claude (see [the Claude-as-author stage review](artifacts/Claude-2026-10-20-claude-as-author.md)), under its own machine client and its own author account. It can only create and revise drafts; an administrator publishes from Admin > Posts.

## What differs from claude-author

- **Client:** `copilot-author`, scope `content.draft`, appended last in `M2MClients` (appended so no existing positional secret name shifts). Secret: `ClientSecret__CopilotAuthor`; no secret set means the client is inactive.
- **Author:** the authoring controllers (posts, pages, collaboration) resolve the author from the token subject through `Authoring:ClientAuthors:{clientId}` (here `copilot-author` -> `Copilot`); any other client keeps `Authoring:AuthorUserName`, default `Claude`. The subject is set by the token endpoint only after the secret is verified. The author account must exist as a user (Admin > Users), or the call is refused.
- **Helper:** `docs/Copilot-author.py` in the workspace root (macOS, Python 3): reads the secret from the Keychain, same actions as `Claude-author.ps1`.

## What the human does (the secret is yours)

1. Keychain, hidden prompt: `security add-generic-password -a adventures -s adventures/m2m/copilot-author/copilot-author -w`
2. Production: in the SmarterASP panel, API site, environment secrets: `ClientSecret__CopilotAuthor` = the same value; restart the API site (after this branch is merged and deployed, together with the matching Adventures.Foundation change).
3. Confirm the `Copilot` user exists in Admin > Users (or change `Authoring:ClientAuthors` to the account name that does).

Then `python3 docs/Copilot-author.py tools` proves the connection and scope, and `python3 docs/Copilot-author.py post --file <post.md>` creates a draft.
