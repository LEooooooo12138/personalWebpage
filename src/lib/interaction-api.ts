import { randomUUID } from "node:crypto";
import { IdempotencyConflict, type NoteCursor } from "./db/interactions";
import { visitPages } from "./db/schema";

export class InputError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

export function json(data: unknown, status = 200, cacheSeconds = 0) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": cacheSeconds ? `public, max-age=0, s-maxage=${cacheSeconds}` : "private, no-store",
    },
  });
}

export async function handle(action: () => Promise<Response>): Promise<Response> {
  try {
    return await action();
  } catch (error) {
    if (error instanceof InputError) return json({ error: error.message }, error.status);
    if (error instanceof IdempotencyConflict) return json({ error: "Request ID already used with different data." }, 409);
    // Avoid exposing connection strings, request data or session identifiers.
    console.error("Interaction unavailable", error instanceof Error ? error.name : "unknown");
    return json({ error: "Interaction service temporarily unavailable." }, 503);
  }
}

export async function readBody(request: Request): Promise<Record<string, unknown>> {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new InputError("Expected a JSON object.");
  return body;
}

export function inputText(value: unknown, field: string, limit: number) {
  if (typeof value !== "string" || value.length > limit) throw new InputError(`Invalid ${field}.`);
  return value.trim();
}

// Old clients omit the ID. Only a client-supplied ID can deduplicate transport retries.
export function submissionId(value: unknown): string {
  if (value === undefined) return randomUUID();
  if (typeof value !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(value)) {
    throw new InputError("Invalid submission ID.");
  }
  return value;
}

export function pageName(value: unknown) {
  if (value === undefined) return "home";
  const page = inputText(value, "page", 32).toLowerCase();
  if (!visitPages.some((name) => name === page)) throw new InputError("Invalid page.");
  return page;
}

export function noteCursor(raw: string | null): NoteCursor | undefined {
  if (raw === null) return undefined;
  if (raw.length <= 512 && /^[A-Za-z0-9_-]+$/.test(raw)) {
    try {
      const pair: unknown = JSON.parse(Buffer.from(raw, "base64url").toString());
      if (Array.isArray(pair) && pair.length === 2 && typeof pair[0] === "string"
        && new Date(pair[0]).toISOString() === pair[0] && typeof pair[1] === "string" && pair[1]) {
        return [pair[0], pair[1]];
      }
    } catch { /* Malformed timestamp or JSON. */ }
  }
  throw new InputError("Invalid cursor.");
}
