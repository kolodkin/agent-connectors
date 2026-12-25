import { z } from "zod";
import type { Ctx } from "../../ctx.ts";
import type { McpServer } from "../../sdk.ts";
import { run } from "../../tool_result.ts";
import { devtoRequest } from "./client.ts";

type Tags = string | string[];

interface ArticleFields {
  title?: string;
  body_markdown?: string;
  tags?: Tags;
  series?: string;
  canonical_url?: string;
  description?: string;
  main_image?: string;
}

/** Accepts "#ai #mcp", "ai, mcp" or ["#ai", "mcp"]; returns ["ai", "mcp"]. */
export function normalizeTags(tags: Tags): string[] {
  const list = [tags].flat().flatMap((t) => t.split(/[\s,]+/)).filter(Boolean).map((t) => t.replace(/^#/, ""));
  if (list.length > 4) throw new RangeError(`dev.to allows at most 4 tags, got ${list.length}`);
  const bad = list.filter((t) => !/^[a-z0-9]+$/.test(t));
  if (bad.length) throw new RangeError(`Tags must be lowercase letters and digits only: ${bad.join(", ")}`);
  return list;
}

// dev.to lets front matter in the body override the JSON fields, including `published`.
// The check mirrors Forem's own (`\A[[:space:]]*---`): Ruby counts U+0085 as space, JS `\s` does not.
const hasFrontMatter = (body?: string) => /^[\s\u0085]*---/.test(body ?? "");

/** Validated content fields for the request body. Never contains `published`. */
function content(f: ArticleFields): Record<string, unknown> {
  if (f.title !== undefined && !f.title.trim()) throw new RangeError("title must not be empty");
  if (hasFrontMatter(f.body_markdown)) {
    throw new RangeError("body_markdown must not start with front matter (---); pass title, tags etc. as fields");
  }
  const { title, body_markdown, series, canonical_url, description, main_image } = f;
  const article = { title, body_markdown, series, canonical_url, description, main_image };
  return f.tags === undefined ? article : { ...article, tags: normalizeTags(f.tags) };
}

// deno-lint-ignore no-explicit-any
const summary = (a: any) => ({
  id: a.id,
  title: a.title,
  published: a.published,
  url: a.url,
  published_at: a.published_at,
  tags: a.tag_list,
  page_views_count: a.page_views_count,
  positive_reactions_count: a.positive_reactions_count,
  comments_count: a.comments_count,
});

const LIST_PATH = { all: "/articles/me/all", published: "/articles/me/published", drafts: "/articles/me/unpublished" };

export async function whoami(ctx: Ctx) {
  const me = await devtoRequest(ctx, "GET", "/users/me");
  return { username: me.username, name: me.name };
}

export async function listArticles(ctx: Ctx, status: keyof typeof LIST_PATH, page?: number, per_page?: number) {
  const articles = await devtoRequest(ctx, "GET", LIST_PATH[status], { query: { page, per_page } });
  return articles.map(summary);
}

// deno-lint-ignore no-explicit-any
async function findMine(ctx: Ctx, id: number): Promise<any> {
  // GET /articles/{id} only serves published articles, so find it among my own.
  // shortcut: reads one page of 1000, upgrade to paging if the account ever has more articles.
  const articles = await devtoRequest(ctx, "GET", LIST_PATH.all, { query: { per_page: 1000 } });
  // deno-lint-ignore no-explicit-any
  const a = articles.find((a: any) => a.id === id);
  if (!a) throw new RangeError(`No article ${id} in your dev.to account`);
  return a;
}

export async function getArticle(ctx: Ctx, id: number) {
  const a = await findMine(ctx, id);
  return { ...summary(a), description: a.description, canonical_url: a.canonical_url, body_markdown: a.body_markdown };
}

export async function createDraft(ctx: Ctx, fields: ArticleFields & { title: string; body_markdown: string }) {
  const article = { ...content(fields), published: false };
  const a = await devtoRequest(ctx, "POST", "/articles", { body: { article } });
  // A new article has `published_at` only if dev.to published it against the request.
  if (a.published_at) throw new Error(`dev.to published this article instead of saving a draft. Unpublish it at ${a.url}/edit`);
  return { id: a.id, edit_url: `${a.url}/edit` };
}

export async function updateArticle(ctx: Ctx, id: number, fields: ArticleFields) {
  const article = content(fields);
  if (Object.values(article).every((v) => v === undefined)) throw new RangeError("Give at least one field to update");
  const a = await devtoRequest(ctx, "PUT", `/articles/${id}`, { body: { article } });
  // PUT answers in the "show" shape: `tags` is the array, and there is no `published`.
  const saved = { id: a.id, title: a.title, url: a.url, tags: a.tags };
  return hasFrontMatter(a.body_markdown)
    ? { ...saved, warning: "This article's body has front matter, which overrides title, tags and other fields, so some edits may not have applied. Edit this article on dev.to instead." }
    : saved;
}

export async function publishArticle(ctx: Ctx, id: number) {
  await devtoRequest(ctx, "PUT", `/articles/${id}`, { body: { article: { published: true } } });
  // Front matter with `published: false` wins on dev.to, and the PUT answer has no `published`: read it back.
  const a = await findMine(ctx, id);
  if (!a.published) throw new Error("dev.to kept it a draft: its body has front matter with 'published: false'. Publish it on dev.to.");
  return summary(a);
}

const id = z.number().int().positive().describe("Article id from devto_list_articles or devto_create_draft");
const FIELDS = {
  title: z.string(),
  body_markdown: z.string().describe("Article body in Markdown, without front matter"),
  tags: z.union([z.string(), z.array(z.string())])
    .describe('Up to 4 tags, lowercase letters and digits, e.g. "#ai #mcp" or ["ai", "mcp"]'),
  series: z.string().optional(),
  canonical_url: z.string().optional(),
  description: z.string().optional(),
  main_image: z.string().optional().describe("Cover image URL"),
};

export function registerTools(server: McpServer, ctx: Ctx): void {
  server.registerTool("devto_whoami", {
    title: "dev.to: who am I",
    description: "Returns the owner's dev.to username and name. Use it to check the dev.to connection works.",
    annotations: { readOnlyHint: true },
  }, () => run(() => whoami(ctx)));

  server.registerTool("devto_list_articles", {
    title: "dev.to: list my articles",
    description: "Lists the owner's dev.to articles with views, reactions and comment counts. status: all, published or drafts.",
    inputSchema: {
      status: z.enum(["all", "published", "drafts"]),
      page: z.number().int().min(1).optional(),
      per_page: z.number().int().min(1).max(1000).optional().describe("Default 30"),
    },
    annotations: { readOnlyHint: true },
  }, ({ status, page, per_page }) => run(() => listArticles(ctx, status, page, per_page)));

  server.registerTool("devto_get_article", {
    title: "dev.to: get one of my articles",
    description: "Returns one of the owner's dev.to articles, draft or published, including body_markdown.",
    inputSchema: { id },
    annotations: { readOnlyHint: true },
  }, ({ id }) => run(() => getArticle(ctx, id)));

  server.registerTool("devto_create_draft", {
    title: "dev.to: create a draft",
    description:
      "Creates an unpublished draft on dev.to and returns its id and editor URL. It never publishes; give the owner the editor URL to review.",
    inputSchema: FIELDS,
  }, (args) => run(() => createDraft(ctx, args)));

  server.registerTool("devto_update_article", {
    title: "dev.to: edit an article",
    description: "Edits the content of a dev.to article or draft. Send only the fields to change. It never changes whether the article is published, but edits to an already published article are public at once: make those only when the owner asked for that edit.",
    inputSchema: { id, fields: z.object(FIELDS).partial() },
  }, ({ id, fields }) => run(() => updateArticle(ctx, id, fields)));

  server.registerTool("devto_publish_article", {
    title: "dev.to: publish a draft",
    description:
      "Publishes a draft publicly on dev.to. Call this ONLY after the owner has explicitly said in this chat to publish this specific draft. Never call it on your own initiative, and never straight after creating or editing a draft.",
    inputSchema: { id },
    annotations: { destructiveHint: true },
  }, ({ id }) => run(() => publishArticle(ctx, id)));
}
