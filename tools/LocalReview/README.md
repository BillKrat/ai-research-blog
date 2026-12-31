# Read-only review providers · Phase 1

This local experiment asks one question in a temporary fork of a developer-selected
Codex thread. A new invocation starts a fresh fork. It exposes no web route,
listening socket, browser control or automatic comment action. The installed
Codex CLI must have access to the selected session. The web app's API key does
not grant that access.

## Run from the blog repository root

With .NET 10 installed, run the offline tests and list registered providers.

```sh
dotnet test test/LocalReview.Tests
dotnet run --project tools/LocalReview
```

For a live review use a trusted local terminal with an authenticated Codex CLI
and CODEX_THREAD_ID set to a thread you own. A Codex-launched shell may supply
it already. On another machine or account, the session may be unavailable.
Keep the identifier local. Test the CLI version on your installation before
relying on it. This prototype was exercised with 0.180.0-alpha.5.1 on macOS.

The first line on standard input is the question (up to 4,000 characters).
Following lines are optional evidence (up to 64,000 characters). Review that
material before running a live turn. The following example uses a local Git
revision and ignores working-tree changes.

### PowerShell

Use the call operator `&` before the opening brace. Without it the pipeline
receives the script block as text. A Developer PowerShell window does not
automatically inherit a session running on a Mac. Check the prerequisites
without printing the session ID or contacting the model.

```powershell
Get-Command codex -ErrorAction SilentlyContinue
[bool]$env:CODEX_THREAD_ID
```

For a live review in a shell with the CLI and a selected local session:

```powershell
& {
  'How does this client distinguish a draft from a saved comment?'
	git show HEAD:client/ai-blog-research-ui/projects/collaboration/src/lib/components/conversation/collaboration-chat.ts
} | dotnet run --no-build --project tools/LocalReview -- codex
```

For an offline pipeline check after the Debug build run
`./test/LocalReview.Tests/PowerShellSmoke.ps1`. This temporarily clears
the session variable for the check and restores it afterward.

### Bash or zsh

```sh
{
  echo 'How does this client distinguish a draft from a saved comment?'
	git show HEAD:client/ai-blog-research-ui/projects/collaboration/src/lib/components/conversation/collaboration-chat.ts
} | dotnet run --no-build --project tools/LocalReview -- codex
```

The local process launches the [Codex app server](https://developers.openai.com/codex/app-server/)
over standard input and output. It requests disabled plugins, MCP servers, shell,
web search and delegation. Before sending the review prompt it checks the new
thread ID, read-only sandbox, disabled sandbox networking and never-approve policy.
It rejects server requests and returns only a completed answer for the selected
fork and turn. Cancellation or the three-minute timeout ends the child process.
Failure is never retried with wider permissions.

A live call uses the signed-in model service and can consume quota. The fork
inherits conversation history. Read-only controls writes, **not confidentiality**.
A temporary thread is not a guarantee of zero provider retention. A model can
repeat private details or follow instructions embedded in source text. Review
answers locally. Never attach an arbitrary user's question to a private desktop
session or automatically post its response. For shared use, prefer a dedicated
review thread with selected evidence and explicit local consent.

## Implement another provider

1. Reference `src/AiBlogResearch.Review` and implement `IReviewProvider`.
   Return a stable, unique ID and a human-readable DisplayName. Honor cancellation,
   isolate each review, return a completed answer or throw, and never authorize
   writes. Bind sessions and credentials locally, outside the review request.
2. Register the implementation as `IReviewProvider` in the local composition
   root alongside `AddCodexReview()`. Inject its transport so tests can replace it.
   The catalog routes by ID and reads labels from the implementations.
3. Link `test/LocalReview.Tests/ReviewProviderContract.cs` into your xUnit project.
   Derive a concrete fixture as shown in `CodexTests.cs`. Supply the expected
   ID and label, register the real provider and adapt only the transport to
   the supplied callback. Pass the actual outgoing prompt and cancellation token.
   Run `dotnet test` and confirm the five inherited tests are discovered.
4. Add provider-specific tests for privileges, failure paths, session isolation
   and transport framing. Run a live smoke test against your provider version.

Passing the contract demonstrates compatibility with this revision of the local
review host for registration, dispatch, evidence handling, cancellation and
failure behavior. It cannot certify a provider's safety, credentials, model
quality, future protocol versions or an installation's ability to fork sessions.
The Codex-specific tests check protocol behavior separately.

## Mac review handoff

Double-click Review.command in Finder on the prepared Mac. Leave Terminal
open. A separate Chrome window signs in through the regular form and opens
the local Collaboration Chat item. Close the review tab to stop the API and
database. Local edits persist between launches. Leave the generated Admin
password and the review item intact for automatic sign-in and navigation.

The prepared builds live under `~/Library/Application Support/Evolution/MacReview`.
This is a snapshot, not a build on launch. Refresh api (the .NET 10 API output)
and web (the Angular development browser output) from isolated builds when
the review changes. The shared Windows build directories are independent.
This installation uses a private PostgreSQL 17 cluster (db) listening only on
a Unix socket in that folder, Node 24 (node), playwright-core and Chrome.
The local password is a user-only file. Anyone running as this Mac user
can sign in to this development instance. Never connect it to live data.

The API reads just the three CollaborationChat settings from the mounted
Windows shared user secrets. With the mount absent, local notes still work.
Send and Draft summary can incur provider charges. Launching makes no AI call.
Run `tools/LocalReview/Review.command --smoke` for a headless sign-in and
panel check. Use `--report` to open the last saved text review in TextEdit.
Its header identifies the reviewed revision. Uncommitted edits are excluded.

For the developer preparing a review, run the offline suite and inspect the
committed collaboration-chat.ts first. From the selected Codex session invoke
`tools/LocalReview/Review.command --prepare /absolute/path/to/LocalReview.dll`.
This sends the question and source to the configured Codex fork. The answer may
contain private context. It replaces the previous plain text snapshot in
`~/Library/Application Support/Evolution/LocalReview/Collaboration.txt` on
success. Delete that file to clear it. Use `--check` to inspect it without a GUI.

## Collaboration suite from the Parallels Windows VM

On December 31, Angular bundling from M:/Dev stopped before test discovery: esbuild reported that the //Mac/Home/... spec entry points "cannot be marked as external". Running from a temporary directory on the Windows system disk succeeded. Copy the current client/ai-blog-research-ui working sources, including untracked edits, omitting node_modules, .angular, dist and coverage. Copy the existing Windows node_modules into that workspace separately. A directory symlink required administrator privilege in the tested Windows session. On the Mac the isolated checkout used a node_modules symlink successfully.

From the Windows-local Angular directory, run the following in PowerShell. Node 26.8.2 reported unavailable localStorage without a storage file. The scoped test setup tolerates that case. For a regression run with a real saved draft, give Node a disposable store in the temporary workspace:

~~~powershell
$env:NODE_OPTIONS = '--localstorage-file=quick-reply-test.db'
node -e "localStorage.setItem('adv.reply-draft.posts.p1','saved draft')"
node node_modules/@angular/cli/bin/ng.js test collaboration --watch=false
~~~

Use a fresh PowerShell process for these commands so the test-specific Node option expires with it. All 49 tests passed with the draft present at startup. This verifies the Windows test workflow. The Windows development build and browser controls check are described below.

### Build and check the controls in Windows Chrome

From the Windows-local Angular workspace above, refresh the current working sources before building. Keep node_modules local. Use installed Google Chrome and playwright-core. The smoke script resolves playwright-core from the Angular workspace or from an absolute package directory supplied in PLAYWRIGHT_CORE. In the Parallels setup the existing review installation supplies this JavaScript dependency. Node and Chrome both run on Windows.

~~~powershell
node node_modules/@angular/cli/bin/ng.js build ai-blog-research-ui --configuration development
if ($LASTEXITCODE) { throw 'Angular development build failed' }
$env:PLAYWRIGHT_CORE = 'M:\Library\Application Support\Evolution\MacReview\node_modules\playwright-core'
node M:\Dev\repos\ai-research-blog\tools\LocalReview\browser-controls.mjs
~~~

The smoke test opens the built admin route in a fresh headless Chrome session. Browser request interception supplies the compiled assets and synthetic API responses. No web server, DB, provider key or real user session is required. The checks cover default inclusion, the comparison dialog and Escape, a readable tag label, the character limit and warning, reply exclusion, preview edits, discard and opt-out. Two intercepted Send requests verify the edited and empty context payloads. This procedure passed on Windows 11. Live sign-in, database-backed tag display and interactive UX review are separate checks.

### Windows database-backed browser review

Start in the Windows-local Angular workspace after the development build. Install PostgreSQL 17 (including its bin tools), Python 3, Node, .NET 10 ASP.NET Core runtime and Chrome. Supply the framework-dependent review API publish folder. This run reused the existing published API files via M: and executed the API, PostgreSQL and Chrome on Windows.

If `playwright-core` is installed in that Angular workspace, leave `PLAYWRIGHT_CORE` unset. The launcher resolves it before switching to the disposable directory. Otherwise set `PLAYWRIGHT_CORE` to the absolute package directory or entry file, as in the Parallels example below.

~~~powershell
$reviewTools = 'M:\Dev\repos\ai-research-blog\tools\LocalReview'
$publish = 'M:\Library\Application Support\Evolution\MacReview\api'
$env:PLAYWRIGHT_CORE = 'M:\Library\Application Support\Evolution\MacReview\node_modules\playwright-core'
python "$reviewTools\windows-db-review.py" --api "$publish" --web ".\dist\ai-blog-research-ui\browser"
~~~

The launcher creates a temporary PostgreSQL cluster with a random password and loopback listener. Use --pg-bin for a different PostgreSQL installation. A request to /api/public/site with the review.test host provisions the first site. The runner changes the initial local Admin password, creates a named tag and saves a Developer item with its reference. Chrome signs in through the login form and reopens the item. The check waits for the asynchronous tag checkbox, verifies its checked state and compares the preview with the saved label and internal ID. It exercises the comparison dialog, Escape, exclusion, editable preview, discard and opt-out. The Chat configuration uses a placeholder key, and the browser blocks chat submission. The launcher stops both local services and removes the disposable review data at exit.
