import { createHandler } from "./app.ts";
import { loadConfig } from "./config.ts";

const config = loadConfig((name) => Deno.env.get(name));
if (!config.devtoApiKey) console.log("DEVTO_API_KEY is not set: dev.to tools are disabled");
const kv = await Deno.openKv();

Deno.serve(createHandler({
  config,
  kv,
  fetch: globalThis.fetch.bind(globalThis),
  now: Date.now,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}));
