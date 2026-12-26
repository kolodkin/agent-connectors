# agent-connectors

Personal chat connectors (remote MCP servers) built with Deno. The first one lets
ChatGPT or Claude read your data from the Google Health app; the second drafts and
publishes your dev.to posts and finds articles worth reading.

## Tools

| Tool | What it does |
|---|---|
| `list_data_types` | The health data you can read |
| `get_health_data` | One type over a date range |
| `get_daily_summary` | One day at a glance |
| `devto_whoami` | Your dev.to username; checks the API key works |
| `devto_list_articles` | Your articles with their views, reactions and comments |
| `devto_get_article` | One of your articles in full |
| `devto_search_articles` | Public articles by keywords or tag |
| `devto_create_draft` | Creates a draft |
| `devto_update_article` | Edits an article |
| `devto_publish_article` | Publishes a draft |

How they behave: [Google Health](docs/google_health.md) and [dev.to](docs/devto.md).

## One-time setup

Follow [setup/google.md](setup/google.md), and [setup/devto.md](setup/devto.md) if you want the dev.to tools.

Connector URL for Claude or ChatGPT: `<BASE_URL>/mcp`.

How sign-in works, who can get in, the environment variables and the weekly re-login:
[docs/connecting.md](docs/connecting.md).

## Development

```bash
deno task test    # offline test suite
deno task check   # type-check
deno task dev     # run locally on :8000 (needs the env vars from docs/connecting.md)
```

Try it with MCP Inspector: `npx @modelcontextprotocol/inspector`, transport *Streamable HTTP*, URL `http://localhost:8000/mcp`.
