# dev.to connector — setup

Needs the Google setup first ([google.md](google.md)): the dev.to tools sit behind the
same sign-in. How the tools behave is in [docs/devto.md](../docs/devto.md).

1. dev.to → **Settings → Extensions → DEV Community API Keys** → enter a description
   (e.g. `agent-connectors`) → **Generate API Key**. Copy it.
2. Deno Deploy → your app → **Settings → Environment Variables** → add `DEVTO_API_KEY`
   as a *secret*, then redeploy.
3. In your chat app, reconnect the connector (or refresh its tool list) and ask
   *"who am I on dev.to?"*. `devto_whoami` should return your username.

Chat apps you connected before setting the key keep their access and gain the dev.to
tools without a new *Allow access?* prompt. Remove any connector you don't want posting.

Without `DEVTO_API_KEY` the server logs `DEVTO_API_KEY is not set: dev.to tools are disabled`
at startup.

Before you use the tools, read [what the server cannot enforce](../docs/devto.md#what-the-server-cannot-enforce).

To revoke access, delete the key on the same dev.to settings page.
