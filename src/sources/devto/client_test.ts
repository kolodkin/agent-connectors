import { assert, assertEquals, assertRejects } from "@std/assert";
import { json, type Route, withCtx } from "../../testing.ts";
import { DEVTO_API, devtoRequest } from "./client.ts";

const KEY = "devto-secret-key";
const withDevto = (routes: Record<string, Route>, fn: Parameters<typeof withCtx>[1]) =>
  withCtx({ routes, config: { devtoApiKey: KEY } }, fn);

// req: devto, key, redirect
Deno.test("every request sends the Forem v1 headers, query and JSON body", async () => {
  const routes = { [`POST ${DEVTO_API}/articles`]: () => json({ id: 1 }, 201) };
  await withDevto(routes, async (ctx, calls) => {
    assertEquals(await devtoRequest(ctx, "POST", "/articles", { query: { page: 2, skip: undefined }, body: { a: 1 } }), { id: 1 });
    const req = calls[0];
    assertEquals(req.headers.get("api-key"), KEY);
    assertEquals(req.headers.get("accept"), "application/vnd.forem.api-v1+json");
    assertEquals(req.headers.get("content-type"), "application/json");
    assertEquals(req.headers.get("user-agent"), "agent-connectors");
    assertEquals(new URL(req.url).search, "?page=2");
    assertEquals(req.redirect, "error");
    assertEquals(await req.json(), { a: 1 });
  });
});

// req: devto, errors, messages
Deno.test("401, 422 and 429 map to clear messages", async () => {
  for (const [status, body, message] of [
    [401, { error: "unauthorized", status: 401 }, "dev.to rejected the API key"],
    [422, { error: "Title can't be blank", status: 422 }, "dev.to rejected the article: Title can't be blank"],
    [429, {}, "dev.to rate limited the request, try again later"],
    [500, { error: "boom" }, "dev.to API 500"],
  ] as const) {
    await withDevto({ [`GET ${DEVTO_API}/users/me`]: () => json(body, status) }, async (ctx) => {
      await assertRejects(() => devtoRequest(ctx, "GET", "/users/me"), Error, message);
    });
  }
});

// req: devto, key, errors
Deno.test("an error never carries the API key, even if dev.to echoes it", async () => {
  for (const status of [400, 422]) {
    await withDevto({ [`GET ${DEVTO_API}/users/me`]: () => new Response(`bad key ${KEY}`, { status }) }, async (ctx) => {
      const e = await assertRejects(() => devtoRequest(ctx, "GET", "/users/me"), Error);
      assert(!e.message.includes(KEY), e.message);
    });
  }
});

Deno.test("without a key nothing is sent", async () => {
  await withCtx({}, async (ctx, calls) => {
    await assertRejects(() => devtoRequest(ctx, "GET", "/users/me"), Error, "DEVTO_API_KEY");
    assertEquals(calls.length, 0);
  });
});

// req: devto, key, errors
Deno.test("a key the runtime refuses as a header value is not echoed in the error", async () => {
  const bad = "abc\nSECRET";
  await withCtx({ config: { devtoApiKey: bad } }, async (ctx) => {
    ctx.fetch = globalThis.fetch; // real fetch: it throws on the header before any network use
    const e = await assertRejects(() => devtoRequest(ctx, "GET", "/users/me"), Error, "Could not reach dev.to");
    assert(!e.message.includes("SECRET"));
  });
});

// req: devto, key, errors
Deno.test("a non-JSON success body is not quoted in the error", async () => {
  await withDevto({ [`GET ${DEVTO_API}/users/me`]: () => new Response(`${KEY} <html>`) }, async (ctx) => {
    const e = await assertRejects(() => devtoRequest(ctx, "GET", "/users/me"), Error, "non-JSON response");
    assert(!e.message.includes(KEY));
  });
});
