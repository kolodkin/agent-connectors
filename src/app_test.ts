import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { createHandler } from "./app.ts";
import { issueTokens } from "./auth/store.ts";
import { GOOGLE_TOKEN_URL, saveGoogleLogin } from "./google/oauth.ts";
import { Client, StreamableHTTPClientTransport } from "./sdk.ts";
import { HEALTH_API } from "./sources/google-health/client.ts";
import { json, ownerLogin, TEST_CONFIG, withCtx } from "./testing.ts";

const BASE = TEST_CONFIG.baseUrl;
const API = `${HEALTH_API}/v4/users/me/dataTypes`;

// req: connect, token, needed
Deno.test("unauthenticated /mcp gets 401 pointing at resource metadata", async () => {
  await withCtx({}, async (ctx) => {
    const res = await createHandler(ctx)(new Request(`${BASE}/mcp`, { method: "POST", body: "{}" }));
    assertEquals(res.status, 401);
    assert(res.headers.get("www-authenticate")?.includes("oauth-protected-resource"));
  });
});

// req: connect, register, root page
Deno.test("root, metadata and unknown paths", async () => {
  await withCtx({}, async (ctx) => {
    const handler = createHandler(ctx);
    const root = await handler(new Request(`${BASE}/`));
    assertEquals(root.status, 200);
    assertStringIncludes(await root.text(), `${BASE}/mcp`);
    const meta = await handler(new Request(`${BASE}/.well-known/oauth-authorization-server`));
    assertEquals((await meta.json()).issuer, BASE);
    assertEquals((await handler(new Request(`${BASE}/nope`))).status, 404);
  });
});

// req: health, access, tools
Deno.test("MCP client lists read-only tools and calls get_health_data over Streamable HTTP", async () => {
  const routes = {
    [`POST ${API}/steps/dataPoints:dailyRollUp`]: () =>
      json({ rollupDataPoints: [{ civilStartTime: { date: { year: 2026, month: 9, day: 1 } }, steps: { countSum: "8000" } }] }),
  };
  await withCtx({ routes }, async (ctx) => {
    await saveGoogleLogin(ctx, ownerLogin());
    const { access_token } = await issueTokens(ctx.kv, "client-1", ctx.now());
    const handler = createHandler(ctx);
    const client = new Client({ name: "test", version: "1.0.0" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), {
        fetch: (input: string | URL | Request, init?: RequestInit) => handler(new Request(input, init)),
        requestInit: { headers: { authorization: `Bearer ${access_token}` } },
      }),
    );
    try {
      const { tools } = await client.listTools();
      assertEquals(tools.map((t) => t.name).sort(), ["get_daily_summary", "get_health_data", "list_data_types"]);
      assert(tools.every((t) => t.annotations?.readOnlyHint === true));

      const res = await client.callTool({ name: "get_health_data", arguments: { type: "steps", from: "2026-09-01", to: "2026-09-07" } });
      const data = JSON.parse((res.content as { text: string }[])[0].text);
      assertEquals(data.mode, "daily");
      assertEquals(data.points[0].countSum, "8000");

      const bad = await client.callTool({ name: "get_health_data", arguments: { type: "steps", from: "2026-09-08", to: "2026-09-01" } });
      assertEquals(bad.isError, true);
    } finally {
      await client.close();
    }
  });
});

// req: connect, reconnect, message
// req: connect, reconnect, sign in
Deno.test("when Google access ends, one tool call says to reconnect and the next request must sign in again", async () => {
  const routes = { [`POST ${GOOGLE_TOKEN_URL}`]: () => json({ error: "invalid_grant" }, 400) };
  await withCtx({ routes }, async (ctx) => {
    await saveGoogleLogin(ctx, ownerLogin({ expiresAt: 0 }));
    const { access_token } = await issueTokens(ctx.kv, "client-1", ctx.now());
    const callTool = () =>
      createHandler(ctx)(new Request(`${BASE}/mcp`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${access_token}`,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "get_health_data", arguments: { type: "steps", from: "2026-09-01", to: "2026-09-01" } },
        }),
      }));
    const first = await callTool();
    assertEquals(first.status, 200);
    const { result } = await first.json();
    assertEquals(result.isError, true);
    assertStringIncludes(result.content[0].text, "reconnect");
    assertEquals((await callTool()).status, 401);
  });
});

// req: connect, endpoint, post only
Deno.test("GET and DELETE on /mcp are 405 in stateless mode (no dangling SSE stream)", async () => {
  await withCtx({}, async (ctx) => {
    const handler = createHandler(ctx);
    for (const method of ["GET", "DELETE"]) {
      const res = await handler(new Request(`${BASE}/mcp`, { method }));
      assertEquals(res.status, 405, method);
      assertEquals(res.headers.get("allow"), "POST");
    }
  });
});
