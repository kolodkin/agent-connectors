---
name: vmodel
description: Use when a change alters behavior, before writing its doc, test or code; when adding or changing a test; when editing a page in docs/; and when reviewing a change. Extends devpowers:vmodel with this repo's layers, paths and commands.
---

# V-model in agent-connectors

Load `devpowers:vmodel` first: it has the method. This page holds only what is particular here.

| Layer | Doc of record | Proved in |
|---|---|---|
| Requirements | `docs/<topic>.md`, above `## Spec` | `src/**/*_test.ts` |
| Architecture and design | the same page, under `## Spec` | `src/**/*_test.ts` |
| Implementation | the module's leading comments | the `_test.ts` beside it, no `req:` line |

- **One place for tests.** Every test sits beside its module and runs offline, so a `req:` line in
  any `_test.ts` file is proof. Prefer the highest file that sees the behavior: `src/app_test.ts`
  for the whole server, `routes_test.ts` or `tools_test.ts` for one part.
- **A test may name several statements**, one `// req:` line each, when it asserts each of them.
- **Topics:** `connect` (`connecting.md`), `health` (`google_health.md`), `devto` (`devto.md`).
- **README.md** is the front page and **setup/** holds setup steps. Neither states behavior: link to `docs/`.
- **The repo is public:** no real accounts, tokens, health data or deployment URLs in docs or tests.

## Commands

```bash
deno task test    # every test, offline
deno task check   # type-check
```

There is no checker here. To see what is uncovered, use `devpowers:vmodel-view`.
