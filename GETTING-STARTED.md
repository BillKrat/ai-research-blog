# About the project and installing it

[Back to the README](README.md)

**An AI starter kit for developers, and a complete blog built on it.** The mission is to give every
developer a working foundation for building with AI, so that one person can run something with the
potential to succeed for less than $35 a month, without depending on expensive identity, data or AI
service providers.

> **What the money buys, and from whom.** We do not provide hosting or AI services. The figures are
> what the other parties charge: shared Windows hosting from [SmarterASP.NET](https://www.smarterasp.net)
> (about $38 per quarter on the plan this project runs on, billed by SmarterASP.NET) and an AI
> subscription from the AI provider of your choice (about $20 a month). You can run the whole
> application, including its free HTTPS, on that one hosting plan.

- **The kit is the `Adventures.*` libraries** in
  [Adventures.Foundation](https://github.com/BillKrat/Adventures.Foundation): self-hosted security (JWT
  and machine-to-machine sign-in, no external identity provider), a tenant-scoped data store,
  identity and login, a dynamic entity model, a plug-in and widget seam, a tool manifest, and request
  hardening.
- **This repository is the worked example.** One complete blog application (Angular client, ASP.NET
  Core API, a separate MCP server, Aspire for local composition) that shows how the libraries fit
  together and uses every feature the kit offers today.
- **Scope.** The public work is deliberately one complete, working blog, not a platform. Use it to
  learn from, to start your own, and to run your own site.

It is also an early-stage replacement for [AdventuresOnTheEdge.net](https://AdventuresOnTheEdge.net),
currently powered by a legacy forked project [BlogEngine.NET](https://github.com/BillKrat/BlogAI).

## Install it on your own SmarterASP.NET account

The step-by-step guide is [docs/Claude-install-guide-smarterasp.md](docs/Claude-install-guide-smarterasp.md).
Three layouts are written up. The first two were proved on a real second host; the third is how this project itself runs:

1. **One site, one address (the easiest way to try it).** One SmarterASP.NET site where the API serves the
   client, running on the site's own temporary address with its free certificate. No domain needed.
2. **Three sites on temporary addresses.** A web site, an API site and an MCP site, each on its own
   temporary address with its free certificate. Nothing to buy, and you can attach your own domain to the
   web site afterwards.
3. **Your own domain** for each site, with free certificates, as this project's own hosting is set up.

The guide also lists the traps found on the first real installs (pool settings, the database port,
replacing files on a running site, certificates and CDNs). For running the stack locally and deploying
from GitHub Actions to inexpensive hosting, see [docs/Claude-developer-setup-guide.md](docs/Claude-developer-setup-guide.md). Status: the one-site and three-site layouts
are proved on real hosting (the one-site layout with a locally built upload, since its GitHub workflow has not
been run end to end yet); the one-click listing and a fully scripted installer are not done.
