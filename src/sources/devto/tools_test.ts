import { assert, assertEquals, assertRejects, assertStringIncludes, assertThrows } from "@std/assert";
import { handleMcp } from "../../mcp.ts";
import { json, type Route, withCtx } from "../../testing.ts";
import { DEVTO_API } from "./client.ts";
import { createDraft, getArticle, listArticles, normalizeTags, publishArticle, readArticle, searchArticles, updateArticle, whoami } from "./tools.ts";

const KEY = "devto-secret-key";
const withDevto = (routes: Record<string, Route>, fn: Parameters<typeof withCtx>[1]) =>
  withCtx({ routes, config: { devtoApiKey: KEY } }, fn);

const ARTICLE = {
  id: 7,
  title: "Hello",
  published: false,
  url: "https://dev.to/mark/hello-temp-slug-1",
  published_at: null,
  tag_list: ["ai", "mcp"],
  page_views_count: 3,
  positive_reactions_count: 2,
  comments_count: 1,
  description: "d",
  canonical_url: null,
  body_markdown: "# Hi",
  user: { username: "mark" },
};
const { description: _d, canonical_url: _c, body_markdown: _b, user: _u, tag_list, ...rest } = ARTICLE;
const SUMMARY = { ...rest, tags: tag_list };
// What POST and PUT return: no `published`, tags as an array, tag_list as a string.
const SHOWN = { id: 7, title: "Hello", url: ARTICLE.url, published_at: null, tags: ["ai", "mcp"], tag_list: "ai, mcp", body_markdown: "# Hi" };
const SAVED = { id: 7, title: "Hello", url: ARTICLE.url, tags: ["ai", "mcp"] };

Deno.test("normalizeTags strips '#', splits strings, and enforces dev.to's rules", () => {
  assertEquals(normalizeTags("#ai #mcp"), ["ai", "mcp"]);
  assertEquals(normalizeTags(["#ai", "mcp", "deno2"]), ["ai", "mcp", "deno2"]);
  assertEquals(normalizeTags("ai, mcp"), ["ai", "mcp"]);
  assertEquals(normalizeTags([]), []);
  assertThrows(() => normalizeTags("a b c d e"), RangeError, "at most 4");
  assertThrows(() => normalizeTags(["AI"]), RangeError, "lowercase");
  assertThrows(() => normalizeTags(["web-dev"]), RangeError, "web-dev");
});

Deno.test("whoami returns username and name only", async () => {
  const routes = { [`GET ${DEVTO_API}/users/me`]: () => json({ username: "mark", name: "Mark", email: "x@y.z" }) };
  await withDevto(routes, async (ctx) => assertEquals(await whoami(ctx), { username: "mark", name: "Mark" }));
});

Deno.test("list maps status to the /me endpoint, passes paging, and trims fields", async () => {
  const routes = {
    [`GET ${DEVTO_API}/articles/me/all`]: () => json([ARTICLE]),
    [`GET ${DEVTO_API}/articles/me/published`]: () => json([]),
    [`GET ${DEVTO_API}/articles/me/unpublished`]: () => json([ARTICLE]),
  };
  await withDevto(routes, async (ctx, calls) => {
    assertEquals(await listArticles(ctx, "all"), [SUMMARY]);
    assertEquals(await listArticles(ctx, "published"), []);
    assertEquals(await listArticles(ctx, "drafts", 2, 5), [SUMMARY]);
    assertEquals(new URL(calls[0].url).search, "");
    assertEquals(new URL(calls[2].url).search, "?page=2&per_page=5");
  });
});

Deno.test("get finds a draft among my articles and includes body_markdown", async () => {
  await withDevto({ [`GET ${DEVTO_API}/articles/me/all`]: () => json([ARTICLE]) }, async (ctx) => {
    assertEquals(await getArticle(ctx, 7), { ...SUMMARY, description: "d", canonical_url: null, body_markdown: "# Hi" });
    await assertRejects(() => getArticle(ctx, 8), RangeError, "No article 8");
  });
});

Deno.test("create always sends published: false and returns the editor URL", async () => {
  await withDevto({ [`POST ${DEVTO_API}/articles`]: () => json(SHOWN, 201) }, async (ctx, calls) => {
    // A caller smuggling `published: true` past the types still gets a draft.
    const input = { title: "Hello", body_markdown: "# Hi", tags: "#ai #mcp", series: "s", published: true };
    assertEquals(await createDraft(ctx, input), { id: 7, edit_url: "https://dev.to/mark/hello-temp-slug-1/edit" });
    assertEquals(await calls[0].json(), {
      article: { title: "Hello", body_markdown: "# Hi", tags: ["ai", "mcp"], series: "s", published: false },
    });
  });
});

Deno.test("create fails loudly if dev.to published the article anyway", async () => {
  const routes = { [`POST ${DEVTO_API}/articles`]: () => json({ ...SHOWN, published_at: "2026-09-29T12:00:00Z" }, 201) };
  await withDevto(routes, async (ctx) => {
    await assertRejects(() => createDraft(ctx, { title: "T", body_markdown: "b", tags: [] }), Error, "Unpublish it at");
  });
});

Deno.test("update sends only the given content fields and never published", async () => {
  await withDevto({ [`PUT ${DEVTO_API}/articles/7`]: () => json(SHOWN) }, async (ctx, calls) => {
    const fields = { title: "New", tags: ["#deno"], published: true };
    assertEquals(await updateArticle(ctx, 7, fields), SAVED);
    assertEquals(await calls[0].json(), { article: { title: "New", tags: ["deno"] } });
  });
  const frontMatter = { ...SHOWN, body_markdown: "---\ntitle: Old\n---\ntext" };
  await withDevto({ [`PUT ${DEVTO_API}/articles/7`]: () => json(frontMatter) }, async (ctx) => {
    assertStringIncludes((await updateArticle(ctx, 7, { title: "New" }) as { warning: string }).warning, "front matter");
  });
});

Deno.test("publish is the only call that sends published: true", async () => {
  const put = `PUT ${DEVTO_API}/articles/7`;
  const list = `GET ${DEVTO_API}/articles/me/all`;
  await withDevto({ [put]: () => json(SHOWN), [list]: () => json([{ ...ARTICLE, published: true }]) }, async (ctx, calls) => {
    assertEquals(await publishArticle(ctx, 7), { ...SUMMARY, published: true });
    assertEquals(await calls[0].json(), { article: { published: true } });
  });
  // Front matter with `published: false` wins on dev.to: report that, not success.
  await withDevto({ [put]: () => json(SHOWN), [list]: () => json([ARTICLE]) }, async (ctx) => {
    await assertRejects(() => publishArticle(ctx, 7), Error, "kept it a draft");
  });
});

Deno.test("invalid input fails before any dev.to call", async () => {
  await withDevto({}, async (ctx, calls) => {
    const base = { title: "T", body_markdown: "b", tags: [] };
    await assertRejects(() => createDraft(ctx, { ...base, title: "  " }), RangeError, "title");
    await assertRejects(() => createDraft(ctx, { ...base, tags: "a b c d e" }), RangeError, "at most 4");
    // Front matter could carry `published: true` past the draft default.
    await assertRejects(() => createDraft(ctx, { ...base, body_markdown: "---\npublished: true\n---\nhi" }), RangeError, "front matter");
    // U+0085 and a BOM count as leading space to dev.to's parser.
    for (const lead of ["\n", "\u0085", "\uFEFF ", "\u2028"]) {
      await assertRejects(() => updateArticle(ctx, 7, { body_markdown: `${lead}---\npublished: true\n---` }), RangeError, "front matter");
    }
    await assertRejects(() => updateArticle(ctx, 7, { tags: ["Bad Tag!"] }), RangeError, "lowercase");
    await assertRejects(() => updateArticle(ctx, 7, { title: "" }), RangeError, "title");
    await assertRejects(() => updateArticle(ctx, 7, {}), RangeError, "at least one field");
    assertEquals(calls.length, 0);
  });
});

const hit = (id: number, reactions: number, tag_list: string[]) => ({
  id, title: `T${id}`, user: { username: "ann" }, url: `https://dev.to/ann/t${id}`, tag_list, description: "d",
  public_reactions_count: reactions, comments_count: 1, reading_time_minutes: 4, published_at: "2026-12-01T00:00:00Z",
  body_markdown: "never in a search row",
});

Deno.test("search picks the endpoint, sorts by reactions, and returns compact rows", async () => {
  const hits = [hit(1, 5, ["postgres"]), hit(2, 9, ["rust"]), hit(3, 7, ["postgres", "ai"])];
  const routes = { [`GET ${DEVTO_API}/articles`]: () => json(hits), [`GET ${DEVTO_API}/articles/search`]: () => json(hits) };
  await withDevto(routes, async (ctx, calls) => {
    const byTag = await searchArticles(ctx, { tag: "#postgres", top: 30 });
    assertEquals(byTag.map((a) => a.id), [2, 3, 1]);
    assertEquals(byTag[0], {
      id: 2, title: "T2", author: "ann", url: "https://dev.to/ann/t2", tags: ["rust"], description: "d",
      reactions: 9, comments: 1, reading_time_minutes: 4, published_at: "2026-12-01T00:00:00Z",
    });
    assertEquals(new URL(calls[0].url).search, "?tag=postgres&top=30&per_page=10");

    await searchArticles(ctx, { q: "index", page: 2, per_page: 5 });
    assertEquals(new URL(calls[1].url).search, "?q=index&page=2&per_page=5");

    // dev.to's search ignores `tag`: fetch 100 keyword hits and filter here.
    assertEquals((await searchArticles(ctx, { q: "index", tag: "postgres", per_page: 1 })).map((a) => a.id), [3]);
    assertEquals(new URL(calls[2].url).search, "?q=index&per_page=100");

    await assertRejects(() => searchArticles(ctx, {}), RangeError, "q, tag or both");
    assertEquals(calls.length, 3);
  });
});

Deno.test("read returns a public article's body, cut at max_chars", async () => {
  const article = { ...hit(4, 1, []), body_markdown: "x".repeat(30) };
  await withDevto({ [`GET ${DEVTO_API}/articles/4`]: () => json(article) }, async (ctx) => {
    const head = { id: 4, title: "T4", author: "ann", url: "https://dev.to/ann/t4" };
    assertEquals(await readArticle(ctx, 4), { ...head, body_markdown: "x".repeat(30), truncated: false });
    assertEquals(await readArticle(ctx, 4, 10), { ...head, body_markdown: "x".repeat(10), truncated: true });
  });
});

async function toolNames(config: { devtoApiKey?: string }): Promise<string[]> {
  let names: string[] = [];
  await withCtx({ config }, async (ctx) => {
    const res = await handleMcp(ctx, new Request("https://conn.example.com/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    }));
    // deno-lint-ignore no-explicit-any
    names = (await res.json()).result.tools.map((t: any) => t.name);
  });
  return names;
}

Deno.test("dev.to tools are registered only when DEVTO_API_KEY is set", async () => {
  assert(!(await toolNames({})).some((n) => n.startsWith("devto_")));
  assertEquals((await toolNames({ devtoApiKey: KEY })).filter((n) => n.startsWith("devto_")).sort(), [
    "devto_create_draft", "devto_get_article", "devto_list_articles", "devto_publish_article",
    "devto_read_article", "devto_search_articles", "devto_update_article", "devto_whoami",
  ]);
});
