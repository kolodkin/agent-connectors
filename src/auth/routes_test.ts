import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import type { Ctx } from "../ctx.ts";
import { clearGoogleTokens, GOOGLE_TOKEN_URL, hasGoogleTokens } from "../google/oauth.ts";
import { fakeIdToken, json, type Route, withCtx } from "../testing.ts";
import { handleAuthRoute, requireBearer } from "./routes.ts";

const REDIRECT = "https://chat.example.com/cb";
const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";

function googleReturns(email: string, verified = true): Record<string, Route> {
  return {
    [`POST ${GOOGLE_TOKEN_URL}`]: () =>
      json({
        access_token: "ga",
        expires_in: 3600,
        refresh_token: "gr",
        id_token: fakeIdToken({ email, email_verified: verified }),
      }),
  };
}

async function call(ctx: Ctx, method: string, path: string, body?: BodyInit, headers?: HeadersInit): Promise<Response> {
  const res = await handleAuthRoute(ctx, new Request(`https://conn.example.com${path}`, { method, body, headers }), ["scope.a"]);
  assert(res, `no auth route for ${method} ${path}`);
  return res;
}

async function register(ctx: Ctx): Promise<string> {
  const res = await call(ctx, "POST", "/register", JSON.stringify({ redirect_uris: [REDIRECT], client_name: "ChatGPT" }));
  assertEquals(res.status, 201);
  return (await res.json()).client_id;
}

function authorizeQuery(clientId: string, redirectUri = REDIRECT): string {
  return new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    code_challenge: CHALLENGE,
    code_challenge_method: "S256",
    state: "cs",
  }).toString();
}

/** GET /authorize shows our consent page; returns its form state and the CSRF cookie it set. */
async function consentPage(ctx: Ctx, clientId: string): Promise<{ state: string; cookie: string }> {
  const page = await call(ctx, "GET", `/authorize?${authorizeQuery(clientId)}`);
  assertEquals(page.status, 200);
  const html = await page.text();
  const state = html.match(/name="state" value="([^"]+)"/)![1];
  const cookie = page.headers.get("set-cookie")!.split(";")[0];
  return { state, cookie };
}

/** consent page → owner approves → redirect to Google; returns the Google authorize URL and the callback cookie. */
async function approve(ctx: Ctx, clientId: string): Promise<{ googleUrl: URL; state: string; cookie: string }> {
  const page = await consentPage(ctx, clientId);
  const res = await call(ctx, "POST", "/authorize", new URLSearchParams({ state: page.state, decision: "approve" }), { cookie: page.cookie });
  assertEquals(res.status, 302);
  const googleUrl = new URL(res.headers.get("location")!);
  const cookie = res.headers.get("set-cookie")?.split(";")[0] ?? "";
  return { googleUrl, state: googleUrl.searchParams.get("state")!, cookie };
}

function callback(ctx: Ctx, state: string, cookie?: string): Promise<Response> {
  return call(ctx, "GET", `/oauth/google/callback?state=${state}&code=gcode`, undefined, cookie ? { cookie } : {});
}

/** register → authorize → consent → Google callback; returns our authorization code. */
async function login(ctx: Ctx): Promise<{ clientId: string; code: string }> {
  const clientId = await register(ctx);
  const { googleUrl, state, cookie } = await approve(ctx, clientId);
  assertEquals(googleUrl.searchParams.get("scope"), "openid email scope.a");
  const back = await callback(ctx, state, cookie);
  assertEquals(back.status, 302);
  const loc = new URL(back.headers.get("location")!);
  assertEquals(loc.origin + loc.pathname, REDIRECT);
  assertEquals(loc.searchParams.get("state"), "cs");
  return { clientId, code: loc.searchParams.get("code")! };
}

function exchange(ctx: Ctx, clientId: string, code: string, verifier = VERIFIER) {
  return call(ctx, "POST", "/token", new URLSearchParams({
    grant_type: "authorization_code",
    code,
    client_id: clientId,
    redirect_uri: REDIRECT,
    code_verifier: verifier,
  }));
}

function bearer(ctx: Ctx, token?: string) {
  const headers: HeadersInit = token ? { authorization: `Bearer ${token}` } : {};
  return requireBearer(ctx, new Request("https://conn.example.com/mcp", { method: "POST", headers }));
}

// req: connect, register, metadata
Deno.test("metadata documents point at our endpoints", async () => {
  await withCtx({}, async (ctx) => {
    const pr = await (await call(ctx, "GET", "/.well-known/oauth-protected-resource")).json();
    assertEquals(pr.resource, "https://conn.example.com/mcp");
    assertEquals(pr.authorization_servers, ["https://conn.example.com"]);
    assertEquals((await call(ctx, "GET", "/.well-known/oauth-protected-resource/mcp")).status, 200);
    const as = await (await call(ctx, "GET", "/.well-known/oauth-authorization-server")).json();
    assertEquals(as.token_endpoint, "https://conn.example.com/token");
    assertEquals(as.registration_endpoint, "https://conn.example.com/register");
    assertEquals(as.code_challenge_methods_supported, ["S256"]);
    assertEquals(await handleAuthRoute(ctx, new Request("https://conn.example.com/other"), []), null);
  });
});

Deno.test("full login issues tokens that pass requireBearer, and refresh rotates", async () => {
  await withCtx({ routes: googleReturns("owner@example.com") }, async (ctx) => {
    const { clientId, code } = await login(ctx);
    const res = await exchange(ctx, clientId, code);
    assertEquals(res.status, 200);
    assertEquals(res.headers.get("cache-control"), "no-store");
    const tokens = await res.json();
    assertEquals(await bearer(ctx, tokens.access_token), null);

    const refreshed = await call(ctx, "POST", "/token", new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token,
      client_id: clientId,
    }));
    assertEquals(refreshed.status, 200);
    const reused = await call(ctx, "POST", "/token", new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token,
      client_id: clientId,
    }));
    assertEquals((await reused.json()).error, "invalid_grant");
  });
});

// req: connect, token, code once
// req: connect, token, code binding
Deno.test("a code cannot be replayed or used with the wrong PKCE verifier", async () => {
  await withCtx({ routes: googleReturns("owner@example.com") }, async (ctx) => {
    const first = await login(ctx);
    assertEquals((await exchange(ctx, first.clientId, first.code, "wrong-verifier")).status, 400);
    // a failed attempt still consumes the code
    assertEquals((await exchange(ctx, first.clientId, first.code)).status, 400);

    const second = await login(ctx);
    assertEquals((await exchange(ctx, second.clientId, second.code)).status, 200);
    const replay = await exchange(ctx, second.clientId, second.code);
    assertEquals(replay.status, 400);
    assertEquals((await replay.json()).error, "invalid_grant");
  });
});

// req: connect, owner, email
Deno.test("a different Google account is refused and nothing is stored", async () => {
  await withCtx({ routes: googleReturns("stranger@example.com") }, async (ctx) => {
    const clientId = await register(ctx);
    const { state, cookie } = await approve(ctx, clientId);
    const res = await callback(ctx, state, cookie);
    assertEquals(res.status, 403);
    assert(!(await hasGoogleTokens(ctx)));
  });
});

// req: connect, owner, verified
Deno.test("an unverified Google email is refused", async () => {
  await withCtx({ routes: googleReturns("owner@example.com", false) }, async (ctx) => {
    const clientId = await register(ctx);
    const { state, cookie } = await approve(ctx, clientId);
    assertEquals((await callback(ctx, state, cookie)).status, 403);
  });
});

// req: connect, register, exact address
Deno.test("authorize never redirects to an unregistered redirect_uri", async () => {
  await withCtx({}, async (ctx) => {
    const clientId = await register(ctx);
    const res = await call(ctx, "GET", `/authorize?${authorizeQuery(clientId, "https://evil.example/cb")}`);
    assertEquals(res.status, 400);
    assertEquals(res.headers.get("location"), null);
    assertEquals((await call(ctx, "GET", `/authorize?${authorizeQuery("unknown")}`)).status, 400);
  });
});

// req: connect, token, pkce
Deno.test("authorize without S256 PKCE redirects back with invalid_request", async () => {
  await withCtx({}, async (ctx) => {
    const clientId = await register(ctx);
    const q = new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: REDIRECT, state: "cs" });
    const res = await call(ctx, "GET", `/authorize?${q}`);
    assertEquals(res.status, 302);
    const loc = new URL(res.headers.get("location")!);
    assertEquals(loc.searchParams.get("error"), "invalid_request");
    assertEquals(loc.searchParams.get("state"), "cs");
  });
});

// req: connect, register, self
// req: connect, register, address
Deno.test("register accepts https and localhost redirect URIs only", async () => {
  await withCtx({}, async (ctx) => {
    for (const uri of ["http://evil.example/cb", "not a url"]) {
      const res = await call(ctx, "POST", "/register", JSON.stringify({ redirect_uris: [uri] }));
      assertEquals(res.status, 400);
    }
    for (const uri of ["https://chat.example.com/cb", "http://localhost:6274/cb", "http://127.0.0.1:6274/cb"]) {
      const ok = await call(ctx, "POST", "/register", JSON.stringify({ redirect_uris: [uri] }));
      assertEquals(ok.status, 201, uri);
    }
  });
});

// req: connect, token, code binding
Deno.test("a code is refused for another client or redirect_uri", async () => {
  await withCtx({ routes: googleReturns("owner@example.com") }, async (ctx) => {
    for (const other of [{ client_id: "other" }, { redirect_uri: "https://other.example/cb" }]) {
      const { clientId, code } = await login(ctx);
      const res = await call(ctx, "POST", "/token", new URLSearchParams({
        grant_type: "authorization_code",
        code,
        client_id: clientId,
        redirect_uri: REDIRECT,
        code_verifier: VERIFIER,
        ...other,
      }));
      assertEquals((await res.json()).error, "invalid_grant");
    }
  });
});

// req: connect, token, own
Deno.test("the chat app gets this server's tokens, never Google's", async () => {
  await withCtx({ routes: googleReturns("owner@example.com") }, async (ctx) => {
    const { clientId, code } = await login(ctx);
    const tokens = await (await exchange(ctx, clientId, code)).json();
    assertEquals(Object.keys(tokens).sort(), ["access_token", "expires_in", "refresh_token", "token_type"]);
    for (const google of ["ga", "gr"]) assert(!Object.values(tokens).includes(google));
    assert(code !== "gcode");
  });
});

// req: connect, token, needed, challenge
Deno.test("requireBearer returns 401 with resource metadata when the token is missing or bad", async () => {
  await withCtx({}, async (ctx) => {
    for (const token of [undefined, "garbage"]) {
      const res = await bearer(ctx, token);
      assertEquals(res?.status, 401);
      assertStringIncludes(
        res!.headers.get("www-authenticate")!,
        'resource_metadata="https://conn.example.com/.well-known/oauth-protected-resource"',
      );
    }
  });
});

// req: connect, reconnect, sign in
Deno.test("losing Google access revokes our tokens so the chat client must log in again", async () => {
  await withCtx({ routes: googleReturns("owner@example.com") }, async (ctx) => {
    const { clientId, code } = await login(ctx);
    const tokens = await (await exchange(ctx, clientId, code)).json();
    await clearGoogleTokens(ctx);
    assertEquals((await bearer(ctx, tokens.access_token))?.status, 401);
    const refreshed = await call(ctx, "POST", "/token", new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token,
      client_id: clientId,
    }));
    assertEquals(refreshed.status, 400);
  });
});

// req: connect, approval, page
// req: connect, approval, frame
Deno.test("authorize shows a consent page naming the client and redirect host, and cannot be framed", async () => {
  await withCtx({}, async (ctx) => {
    const clientId = await register(ctx);
    const page = await call(ctx, "GET", `/authorize?${authorizeQuery(clientId)}`);
    assertEquals(page.status, 200);
    assertEquals(page.headers.get("location"), null);
    assertEquals(page.headers.get("x-frame-options"), "DENY");
    assertStringIncludes(page.headers.get("content-security-policy")!, "frame-ancestors 'none'");
    const cookie = page.headers.get("set-cookie")!;
    assertStringIncludes(cookie, "HttpOnly");
    assertStringIncludes(cookie, "SameSite=Strict");
    const html = await page.text();
    assertStringIncludes(html, "ChatGPT");
    assertStringIncludes(html, "chat.example.com");
  });
});

// req: connect, approval, cookie
Deno.test("approval without the consent cookie is refused (cross-site POST)", async () => {
  await withCtx({}, async (ctx) => {
    const clientId = await register(ctx);
    const { state } = await consentPage(ctx, clientId);
    for (const headers of [{}, { cookie: "consent_csrf=forged" }] as Record<string, string>[]) {
      const res = await call(ctx, "POST", "/authorize", new URLSearchParams({ state, decision: "approve" }), headers);
      assertEquals(res.status, 403);
      assertEquals(res.headers.get("location"), null);
    }
  });
});

// req: connect, approval, deny
Deno.test("denying consent redirects back with access_denied and never reaches Google", async () => {
  await withCtx({}, async (ctx) => {
    const clientId = await register(ctx);
    const { state, cookie } = await consentPage(ctx, clientId);
    const res = await call(ctx, "POST", "/authorize", new URLSearchParams({ state, decision: "deny" }), { cookie });
    const loc = new URL(res.headers.get("location")!);
    assertEquals(loc.origin + loc.pathname, REDIRECT);
    assertEquals(loc.searchParams.get("error"), "access_denied");
    assertEquals(loc.searchParams.get("state"), "cs");
    // the pending login is gone: approving afterwards fails
    const again = await call(ctx, "POST", "/authorize", new URLSearchParams({ state, decision: "approve" }), { cookie });
    assertEquals(again.status, 400);
  });
});

// req: connect, approval, escaping
Deno.test("client names are HTML-escaped on the consent page", async () => {
  await withCtx({}, async (ctx) => {
    const res = await call(ctx, "POST", "/register", JSON.stringify({ redirect_uris: [REDIRECT], client_name: "<script>x</script>" }));
    const clientId = (await res.json()).client_id;
    const html = await (await call(ctx, "GET", `/authorize?${authorizeQuery(clientId)}`)).text();
    assertEquals(html.includes("<script>x</script>"), false);
    assertStringIncludes(html, "&lt;script&gt;");
  });
});

// req: connect, approval, first
Deno.test("the Google callback is refused unless the owner approved on the consent page", async () => {
  await withCtx({ routes: googleReturns("owner@example.com") }, async (ctx) => {
    const clientId = await register(ctx);
    const { state } = await consentPage(ctx, clientId); // attacker reads state, skips Approve
    const res = await call(ctx, "GET", `/oauth/google/callback?state=${state}&code=gcode`);
    assertEquals(res.status, 400);
    assertEquals(res.headers.get("location"), null);
    assert(!(await hasGoogleTokens(ctx)));
  });
});

// req: connect, approval, form action
Deno.test("consent page CSP does not block the Approve/Deny redirects (no form-action)", async () => {
  await withCtx({}, async (ctx) => {
    const clientId = await register(ctx);
    const page = await call(ctx, "GET", `/authorize?${authorizeQuery(clientId)}`);
    assertEquals(page.headers.get("content-security-policy")!.includes("form-action"), false);
  });
});

// req: connect, approval, devto
Deno.test("the consent page names dev.to publishing only when DEVTO_API_KEY is set", async () => {
  for (const [config, expected] of [[{}, false], [{ devtoApiKey: "k" }, true]] as const) {
    await withCtx({ config }, async (ctx) => {
      const html = await (await call(ctx, "GET", `/authorize?${authorizeQuery(await register(ctx))}`)).text();
      assertStringIncludes(html, "read access to your data");
      assertEquals(html.includes("publish your dev.to posts"), expected);
    });
  }
});

Deno.test("the Google callback is refused without the cookie of the browser that approved", async () => {
  await withCtx({ routes: googleReturns("owner@example.com") }, async (ctx, calls) => {
    const clientId = await register(ctx);
    const other = await approve(ctx, clientId);
    for (const cookie of [undefined, "login_csrf=forged", other.cookie]) {
      const { state } = await approve(ctx, clientId);
      const res = await callback(ctx, state, cookie);
      assertEquals(res.status, 400);
      assertEquals(res.headers.get("location"), null);
    }
    assertEquals(calls.length, 0); // Google's code is never exchanged
    assert(!(await hasGoogleTokens(ctx)));
  });
});

Deno.test("approving sets a short-lived callback cookie that survives Google's redirect, and the login completes", async () => {
  await withCtx({ routes: googleReturns("owner@example.com") }, async (ctx) => {
    const clientId = await register(ctx);
    const page = await consentPage(ctx, clientId);
    const res = await call(ctx, "POST", "/authorize", new URLSearchParams({ state: page.state, decision: "approve" }), { cookie: page.cookie });
    const [cookie, ...attributes] = res.headers.get("set-cookie")!.split("; ");
    // Lax, not Strict: the browser arrives from Google, another site.
    assertEquals(attributes, ["Path=/oauth/google/callback", "Max-Age=600", "HttpOnly", "Secure", "SameSite=Lax"]);
    const back = await callback(ctx, page.state, cookie);
    const code = new URL(back.headers.get("location")!).searchParams.get("code")!;
    assertEquals((await exchange(ctx, clientId, code)).status, 200);
  });
});
