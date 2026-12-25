# dev.to connector — setup

Needs the Google setup first ([google.md](google.md)): the dev.to tools sit behind the
same sign-in, so only your `ALLOWED_EMAIL` account can use the key.

1. dev.to → **Settings → Extensions → DEV Community API Keys** → enter a description
   (e.g. `agent-connectors`) → **Generate API Key**. Copy it.
2. Deno Deploy → your app → **Settings → Environment Variables** → add `DEVTO_API_KEY`
   as a *secret*, then redeploy.
3. In your chat app, reconnect the connector (or refresh its tool list) and ask
   *"who am I on dev.to?"*. `devto_whoami` should return your username.

Without `DEVTO_API_KEY` the server logs `DEVTO_API_KEY is not set: dev.to tools are disabled`
at startup and offers only the Google Health tools.

## How publishing works

- `devto_create_draft` always creates a draft and returns its editor URL
  (`https://dev.to/<username>/<slug>/edit`). Review it there, or under **Dashboard → Posts**.
- Publish it yourself on dev.to, or tell the chat app to publish that draft:
  `devto_publish_article` is the only tool that can make a post public.
- Tags: at most 4, lowercase letters and digits. `#ai #mcp` works.

To revoke access, delete the key on the same dev.to settings page.
