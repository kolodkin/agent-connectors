import { assertEquals, assertThrows } from "@std/assert";
import { loadConfig } from "./config.ts";

const env = (vars: Record<string, string>) => (name: string) => vars[name];
const FULL = {
  GOOGLE_CLIENT_ID: "id",
  GOOGLE_CLIENT_SECRET: "s",
  ALLOWED_EMAIL: "Me@Example.com",
  BASE_URL: "https://x.deno.dev/",
};

// req: connect, setup, email case
// req: connect, setup, base url
// req: connect, setup, default timezone
Deno.test("loadConfig reads vars, normalizes email and base url, defaults TZ", () => {
  assertEquals(loadConfig(env(FULL)), {
    googleClientId: "id",
    googleClientSecret: "s",
    allowedEmail: "me@example.com",
    baseUrl: "https://x.deno.dev",
    tz: "UTC",
  });
});

Deno.test("loadConfig reads the optional DEVTO_API_KEY", () => {
  assertEquals(loadConfig(env({ ...FULL, DEVTO_API_KEY: " k\n" })).devtoApiKey, "k");
  assertEquals("devtoApiKey" in loadConfig(env({ ...FULL, DEVTO_API_KEY: "" })), false);
});

// req: connect, setup, required
Deno.test("loadConfig lists every missing var", () => {
  assertThrows(
    () => loadConfig(env({ BASE_URL: "https://x" })),
    Error,
    "GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, ALLOWED_EMAIL",
  );
});

// req: connect, setup, invalid timezone
Deno.test("loadConfig rejects an unknown timezone", () => {
  assertThrows(() => loadConfig(env({ ...FULL, TZ: "Mars/Base" })), Error, "Invalid TZ");
});
