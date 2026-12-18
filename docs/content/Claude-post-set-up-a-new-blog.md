---
title: Set up your own blog from this project, start to finish
description: A numbered walk-through from an empty SmarterASP.NET account and two GitHub forks to a live blog on your own domain with automatic deploys, every setting named, with the check to run after each step.
categories: Help
tags: Install, Setup, GitHub, SmarterASP, Hosting, Deploy
comments: true
---

This is the whole setup in order: the GitHub side, the hosting side, the settings that connect them, the first deploy, the first sign-in and keeping it fast. Follow it top to bottom. Every step ends with **Check**, what you should see before you go on. The examples use `global-webnet.com`, this project's own domain; put yours in its place.

**Status.** It is written from the installs we have done, and it is being followed start to finish for the first time on a new domain while it is published. Anything we could not prove is marked *(not yet proved)*, and a closing section records what the first run changed. If a step does not give the **Check**, stop there: the [traps](#traps) at the end and the site's `logs/` folder explain most failures.

## What you end up with

Three sites on one hosting account, each with free HTTPS:

| Address | What it is |
|---|---|
| `www.global-webnet.com` | the Angular client (the pages people read) |
| `api.global-webnet.com` | the API (posts, sign-in, the admin) |
| `mcp.global-webnet.com` | the MCP server, so an AI assistant can draft posts for you to review (it can never publish) |

plus a PostgreSQL database and GitHub Actions that test and then deploy on every merge to `main`. Running cost is the hosting plan (about $38 a quarter on [SmarterASP.NET](https://www.smarterasp.net)) and an AI subscription only if you use the AI features. We do not provide hosting or AI services; you pay those parties directly.

If you only want to try it, a one-site layout on the site's temporary address needs no domain: see the one-site section of [the install guide](https://github.com/BillKrat/ai-research-blog/blob/main/docs/Claude-install-guide-smarterasp.md). This post is the full layout.

## 0. What you need first

- A SmarterASP.NET account with a plan that includes PostgreSQL.
- A domain name whose DNS you control.
- A GitHub account.
- On your own computer: Git, the [GitHub CLI](https://cli.github.com) (`gh`), and for running the tests locally the .NET 10 SDK and Node.js. Sign in once with `gh auth login`.

**Check:** `gh auth status` says you are logged in.

## 1. GitHub: fork both repositories

The app is built against the `Adventures.Foundation` libraries, which the workflows check out next to it, so you need both. Replace `<you>` with your GitHub user name.

```powershell
gh repo fork BillKrat/ai-research-blog --clone=false
gh repo fork BillKrat/Adventures.Foundation --clone=false
```

A fork's workflows are switched off until you allow them: open each fork's **Actions** tab and choose **I understand my workflows, go ahead and enable them**.

Using the original Foundation is fine and needs nothing more. If you keep your own fork of it, you point the workflows at it in step 7.

**Check:** `https://github.com/<you>/ai-research-blog/actions` lists the workflows (Tests, Deploy WebApi, Deploy McpServer.WebApi, Deploy Angular).

## 2. SmarterASP.NET: create three sites

In the hosting panel create three sites: one for the client (`www`), one for the API (`api`) and one for the MCP server (`mcp`). Each gets its own folder and its own application pool; the panel shows the pool a site belongs to. Note each site's **temporary address** (it looks like `account-siteN.dtempurl.com`): it answers with a free certificate before you attach any domain, which makes it your scratch address while you set up.

In our experience the MCP site had to be a **subsite** to get its free certificate.

**Check:** each temporary address opens in a browser over `https://` (an empty or default page is fine).

## 3. The database

Create a PostgreSQL database and a user for it in the panel. Build the connection string from what the panel shows:

```
Host=<db-host>;Port=6432;Database=<db-name>;Username=<db-user>;Password=<password>
```

Two things that cost an earlier install an hour each: the host answers on port **6432** (the panel's template says 5432, which times out), and a password of letters and digits only avoids quoting problems while you install. Try the same login in the panel's pgAdmin first. Keep the connection string in your password manager, not in any file in the repository.

**Check:** the panel's pgAdmin opens the database with that user.

## 4. One FTP user per site

The deploy uploads files over FTP. Create a scoped FTP user for each of the three sites, restricted to that site's folder, and note each user name and password. A scoped user starts in its own folder, so the deploy never needs a folder name. Keep the account's root login out of GitHub.

**Check:** you have three user and password pairs, one per site, and the FTP server name the panel shows.

## 5. Generate the signing key and the encryption key

The API signs its tokens with a long random key, and the MCP site must hold the **same** key to check them. Generate one and keep it in your password manager. Do not reuse anyone else's.

```powershell
[Convert]::ToBase64String([System.Security.Cryptography.RandomNumberGenerator]::GetBytes(48))
```

(That needs PowerShell 7; on macOS or Linux use `openssl rand -base64 48`.)

**Check:** a string of about 64 characters, different each time you run it.

Now run it once more with `32` instead of `48`. This second value is the **encryption key**: the API uses it to encrypt the secrets you save in the admin, such as the mail server password. Keep it in your password manager too. Use a new key for every installation. If you lose it, the saved secrets cannot be read and you have to type them in again.

## 6. Settings on each site's application pool

In the panel open **Pool Manager**, choose the pool that lists your site, open **Environment Variables** and add the settings below. Names use a double underscore. **Restart the site afterwards**: a failed start stays failed until the pool restarts.

**API site**

| Setting | Value |
|---|---|
| `ConnectionStrings__Postgres` | the connection string from step 3 |
| `Jwt__SigningKey` | the signing key from step 5 |
| `Encryption__CurrentKeyId` | `k1` (the name of the key below) |
| `Encryption__Keys__k1` | the encryption key from step 5. Set both or neither: one without the other stops the API from starting |
| `Site__Domain` | your bare domain, `global-webnet.com`. It decides the allowed browser origins and the addresses `https://api.global-webnet.com/` and `https://mcp.global-webnet.com/` |
| `Proxy__Trusted` | only when a CDN is in front: its address ranges, see step 8 |
| `Anthropic__ApiKey` | optional; only for "Ask Claude" on an exception |
| `ClientSecret__ClaudeAuthor` | optional; one random secret per machine client you switch on. No secret, no access |

**MCP site**

| Setting | Value |
|---|---|
| `Jwt__SigningKey` | **exactly** the API's value |
| `Site__Domain` | `global-webnet.com` |
| `Proxy__Trusted` | the same value as the API's, only when a CDN is in front |

The client site is plain files and needs no settings.

The panel cannot edit a variable: to change one, delete it and add it again.

Check the signing key box is not blank after you paste it: an empty value still shows its name in the panel, and the API then answers 503 "configuration incomplete" (the reason is in `logs/startup-*.log` on the site).

**Check:** each pool lists the settings above and the sites have been restarted.

## 7. GitHub: variables and secrets

Open each value from your password manager when asked; `gh secret set` prompts for the value, so it never appears in your shell history. Run these in a terminal, replacing `<you>`.

**Variables** (not secret; they say which domain to build for):

```powershell
gh variable set SITE_DOMAIN --body global-webnet.com --repo <you>/ai-research-blog
```

Only if you use your own fork of the libraries:

```powershell
gh variable set FOUNDATION_REPO --body <you>/Adventures.Foundation --repo <you>/ai-research-blog
```

`SITE_DOMAIN` makes the client call `https://api.global-webnet.com` and makes each deploy check that address's health. Leave `API_URL` unset: it is only for sites that run on temporary addresses, and when set it wins over `SITE_DOMAIN`.

**Secrets** (the FTP details from step 4):

```powershell
gh secret set SMARTERASP_FTP_SERVER --repo <you>/ai-research-blog
gh secret set SMARTERASP_FTP_USERNAME --repo <you>/ai-research-blog
gh secret set SMARTERASP_FTP_PASSWORD --repo <you>/ai-research-blog
gh secret set SMARTERASP_API_FTP_USERNAME --repo <you>/ai-research-blog
gh secret set SMARTERASP_API_FTP_PASSWORD --repo <you>/ai-research-blog
gh secret set SMARTERASP_MCP_FTP_USERNAME --repo <you>/ai-research-blog
gh secret set SMARTERASP_MCP_FTP_PASSWORD --repo <you>/ai-research-blog
```

The first three are the client site's user, the next two the API's, the last two the MCP site's. `FOUNDATION_TOKEN` is needed only if your Foundation fork is private: a fine-grained token with read-only access to that one repository.

**Check:** `gh variable list --repo <you>/ai-research-blog` shows `SITE_DOMAIN`, and `gh secret list --repo <you>/ai-research-blog` shows the seven secret names (values are never shown).

## 8. Domain, DNS and certificates

1. Attach `api.global-webnet.com` to the API site, `mcp.global-webnet.com` to the MCP site, and `global-webnet.com` plus `www.global-webnet.com` to the client site.
2. **Find out where the domain's DNS really lives before you edit anything.** A domain moved through your host can already be delegated to a CDN even while the host's own DNS screen looks active; editing a zone nobody asks changes nothing.
3. Point each name at the hosting account as the panel shows, then request the free certificate for each name and wait until the panel shows it installed.

A free certificate from your host needs the name to resolve straight to your server (a plain record, no proxy in front) and the site root to answer. If you would rather let a CDN such as Cloudflare provide the https, you can, but one extra setting is then **required** on the API and the MCP site, or both stop working:

**What goes wrong without it.** A CDN in its default mode ("Flexible" on Cloudflare) encrypts only between the visitor and the CDN and then talks plain http to your server. The app sees an http request, redirects to https, the CDN fetches over http again, and the address redirects to itself forever. The `curl` check in step 9 shows it as a `307` whose `Location` is the address you asked for.

**The fix.** Tell the app which addresses are your CDN, and it takes the visitor's address and scheme from the CDN's own headers and from nobody else. On the API pool **and** the MCP pool add `Proxy__Trusted`, the CDN's published address ranges separated by commas, then restart both sites. For Cloudflare, this builds the value from its published lists (copy the result into the panel):

```powershell
(((Invoke-RestMethod https://www.cloudflare.com/ips-v4) + "`n" + (Invoke-RestMethod https://www.cloudflare.com/ips-v6)) -split '\s+' | Where-Object { $_ }) -join ','
```

Keep the list current: a range you leave out is simply not trusted, and a range you add wrongly lets that network choose its own address, so list only the CDN's. Leave `Proxy__Trusted` unset when nothing sits in front of the app.

This fixes the loop but not the plain-http leg between the CDN and your server. For that leg to be encrypted too, the server needs its own certificate and the CDN needs a mode that encrypts to the server ("Full"; "Full (strict)" also checks the certificate). *(We ran the first install on Flexible plus `Proxy__Trusted`, which works; the encrypted-leg setup is not yet proved.)*

**Check:** `https://api.global-webnet.com` and `https://mcp.global-webnet.com` open without a certificate warning (before the first deploy the page may be empty or an error; the certificate is what you are checking).

## 9. First deploy

Run the tests first. Push a branch, or from your fork run the Tests workflow, and wait for three green jobs (API, MCP and client). Then deploy in this order, MCP, API, client:

```powershell
gh workflow run deploy-mcp.yml --ref main --repo <you>/ai-research-blog
gh workflow run deploy-webapi.yml --ref main --repo <you>/ai-research-blog
gh workflow run deploy-angular.yml --ref main --repo <you>/ai-research-blog
```

Each workflow tests first and then uploads. The API and MCP deploys put the site offline for a moment (`app_offline.htm`) and end by checking `https://api.global-webnet.com/api/health`, so a deploy that "succeeds" while the app returns 500 shows up as a red run. After this, every merge to `main` deploys only the part whose files changed.

**Check:** all three runs are green, and

```powershell
curl https://api.global-webnet.com/api/health
```

answers `{"status":"Healthy",...}`.

## 10. First sign-in

Open `https://global-webnet.com`. On a new database the first request creates the first site by itself and an administrator account named `Admin` with the password `Admin`. **Sign in as `Admin` at once**: the app will not let you do anything else until you choose a new password.

Then, before anything else:

1. **Write the new password in your password manager.** "Forgot my password" works only when e-mail settings work and the address on the account has been confirmed.
2. Confirm the address on the account (Profile, send the verification mail) so recovery by e-mail works.
3. Create a second administrator before you remove or demote anyone. The app refuses to remove the last one.
4. If an AI assistant will write drafts for you, create its account yourself (Admin, Users) with a strong password. No default `Claude` account exists on an install.

Locked out with no e-mail? The sign-in page has a recovery that proves you control the host by creating one empty file in the API site's `App_Data` folder; nothing is ever reset to a default password.

**Check:** you are signed in, the home page loads, a post page loads, and a reload on a post's address (a deep link) still shows the post.

## 11. Check the whole thing

```powershell
curl -s -o NUL -w "%{http_code}\n" https://api.global-webnet.com/api/health
curl -s -o NUL -w "%{http_code}\n" https://api.global-webnet.com/api/admin/dashboard
curl -s -o NUL -w "%{http_code}\n" https://mcp.global-webnet.com/api/health
```

Expect `200`, `401` (an admin address refuses a stranger) and `200`.

## 12. Keep it fast: one scheduled health check

A shared host stops an idle site, and the first visitor after the gap pays for starting it again (we measured about 1.5 seconds against 50 milliseconds on a warm site). Two small settings keep every site's first screen ready.

1. On the **API** pool add `Health__WarmBaseUrl` = `https://api.global-webnet.com` and restart the site. Without it the check below only tests that the API is up.
2. In the panel open **Scheduled Tasks**, add a task for the URL below, every **5 minutes** (the shortest the panel allows; the task time limit of 20 seconds is plenty), every day. Use `https://`: the `http://` address answers with a redirect.

```
https://api.global-webnet.com/api/health?hosts=all
```

The answer is the API's own state plus counts: `{"status":"Healthy",...,"hosts":{"checked":3,"failed":0,"slowestMs":1671}}`. It asks the API for the first screen of every registered host name, so each is remembered before a visitor needs it, and `status` turns `Degraded` if one fails. It is anonymous, answers counts only, and runs at most once a minute whoever calls. The sites only get separate answers if the API's `Tenancy__OriginHint` setting is `Registered`; with several sites on one API, see the install guide.

**Check:** open the URL yourself and see `"hosts":{"checked":...}`; the panel's **Last Result** column fills in after the first run.

## Updating later

Merge to `main`; the gate tests, then the workflows deploy the part whose files changed. A new seed applies once at start-up and cannot change a value already stored. Before you upload over a running site by hand, download its `web.config`, `appsettings.json` and `*.runtimeconfig.json` and compare: a setting changed on the server is lost if you overwrite the file.

## Traps

- **Edit the right pool.** Each site belongs to exactly one pool, and a pool has a name you can change. Set variables on the pool that lists your site, then restart it.
- **Writing into the wrong folder.** A scoped FTP user already starts in its own folder; a remote path like `/api/` creates `/api/api/`.
- **Replacing files on a running site:** the app holds its files open. Upload `app_offline.htm`, replace the files, then delete it (the workflows do exactly this).
- **Read the logs first.** `logs/` on the API site holds `stdout_*.log`, `startup-*.log` and then `webapi-*.log` once it runs. An API that shows a "reporting app" page names the missing setting.
- **A CDN in front without `Proxy__Trusted` loops every api and mcp address** with a `307` to itself (see step 8).
- **The free certificate allowance can run out.** If a request is not queued, look at the SSL page in the panel before you move DNS.
- **A tab left open on the old version may fail to load a page once after a deploy.** The client reloads itself when that happens.
- **"Password cannot be saved: encryption is not configured on this host"** (for example on Admin > Plugins > Mail): add the two `Encryption__` settings to the API pool (step 6), restart, and save again. Nothing was stored by the failed attempt.
- **Sign-in answers 500:** the API cannot reach the database; check step 3, especially the port.

## What the first run changed

- **2026-12-18, first install on a new domain (orderofthecross.net, Cloudflare in front of all three names).** The three sites were already deployed and healthy on their temporary addresses, but the real `api.` and `mcp.` names answered a `307` to themselves. Cause: Cloudflare in Flexible mode. Fix: `Proxy__Trusted` on the API and MCP pools (now in step 6 and step 8). Both names answered `200` within a minute of the restart, and the API then returned the new site's own title for its real host name.
- The first attempt to set a pool variable on the MCP site failed once with "the hosting service did not complete the operation"; retrying it succeeded. If a pool setting does not stick, check the panel and set it again.
- The mail password could not be saved until the two `Encryption__` settings were added to the API pool (now in steps 5 and 6).
- More corrections follow as the remaining steps (GitHub variables and secrets, the first workflow deploy) are run.
