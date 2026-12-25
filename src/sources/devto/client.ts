import type { Ctx } from "../../ctx.ts";

export const DEVTO_API = "https://dev.to/api";

/** One Forem API v1 call. Error messages never contain the API key. */
export async function devtoRequest(
  ctx: Ctx,
  method: string,
  path: string,
  opts: { query?: Record<string, string | number | undefined>; body?: unknown } = {},
  // deno-lint-ignore no-explicit-any
): Promise<any> {
  const key = ctx.config.devtoApiKey;
  if (!key) throw new Error("DEVTO_API_KEY is not set");
  const url = new URL(DEVTO_API + path);
  for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined) url.searchParams.set(k, String(v));
  // Deno quotes an invalid header value, i.e. the key, in its error: never pass a fetch error on.
  const res = await ctx.fetch(url, {
    method,
    redirect: "error", // a redirect would carry the api-key header to another host
    headers: {
      "api-key": key,
      accept: "application/vnd.forem.api-v1+json",
      "content-type": "application/json",
      "user-agent": "agent-connectors",
    },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  }).catch(() => {
    throw new Error("Could not reach dev.to");
  });
  // A JSON parse error quotes the body, which is not redacted: replace it.
  if (res.ok) {
    return await res.json().catch(() => {
      throw new Error("dev.to returned a non-JSON response");
    });
  }
  if (res.status === 401) throw new Error("dev.to rejected the API key");
  if (res.status === 429) throw new Error("dev.to rate limited the request, try again later");
  const text = (await res.text()).replaceAll(key, "[redacted]").slice(0, 300);
  if (res.status === 422) {
    let detail = text;
    try {
      detail = JSON.parse(text).error ?? text; // Forem: {"error": "<field> <problem>", "status": 422}
    } catch { /* not JSON: keep the text */ }
    throw new Error(`dev.to rejected the article: ${detail}`);
  }
  throw new Error(`dev.to API ${res.status}: ${text}`);
}
