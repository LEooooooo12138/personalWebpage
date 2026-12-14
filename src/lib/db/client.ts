import { createHmac } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createClient, type Client } from "@libsql/client";
import { createClient as createHttpClient } from "@libsql/client/http";

function visitKey(): string {
  const key = process.env.VISIT_HMAC_KEY;
  if (!key || key.length < 32) throw new Error("Set VISIT_HMAC_KEY to a stable random secret (32+ characters)");
  return key;
}

export function hashSessionId(sessionId: string): string {
  return createHmac("sha256", visitKey()).update(sessionId.toLowerCase()).digest("hex");
}

// Scripts create and close their own client. Handlers reuse one per Node.js instance.
export function openDatabase(): Client {
  const { INTERACTION_DB, LOCAL_DB_PATH, TURSO_DATABASE_URL, TURSO_AUTH_TOKEN, VERCEL, VERCEL_ENV } = process.env;
  visitKey();
  if (INTERACTION_DB === "local" && !VERCEL && !VERCEL_ENV) {
    // This path exists only on the developer's machine. Never trace it into a function bundle.
    const path = resolve(/* turbopackIgnore: true */ LOCAL_DB_PATH || "data/interactions.db");
    const legacy = ["portfolio", "guestbook", "visits", "skills"];
    if (legacy.some((name) => path === resolve("data", name + ".db"))) {
      throw new Error("Choose a separate interactions database");
    }
    mkdirSync(/* turbopackIgnore: true */ dirname(path), { recursive: true });
    return createClient({ url: pathToFileURL(path).href, timeout: 5000 });
  }
  if (INTERACTION_DB !== "turso" || !TURSO_DATABASE_URL || !TURSO_AUTH_TOKEN) {
    throw new Error("Set INTERACTION_DB and the corresponding database credentials");
  }
  const url = new URL(TURSO_DATABASE_URL);
  if (!["https:", "libsql:"].includes(url.protocol) || !url.hostname || url.search || url.hash ||
      url.username || url.password || (url.pathname && url.pathname !== "/")) {
    throw new Error("Expected a secure Turso database URL");
  }
  return createHttpClient({ url: TURSO_DATABASE_URL, authToken: TURSO_AUTH_TOKEN });
}

let client: Client | undefined;

export function database(): Client {
  return client ??= openDatabase();
}
