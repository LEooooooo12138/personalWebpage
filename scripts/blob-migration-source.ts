import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { get, list } from "@vercel/blob";
import type { GuestNote } from "../src/types/portfolio";

const prefixes = ["guestbook/notes/", "visits/pages/", "claps/projects/"] as const;
type Item = { pathname: string; etag: string; size: number };
type SavedItem = Item & { body: string };

export type BlobReader = {
  page(prefix: string, cursor?: string): Promise<{ blobs: Item[]; hasMore: boolean; cursor?: string }>;
  read(pathname: string): Promise<{ body: string; etag: string }>;
};

export type History = {
  notes: GuestNote[];
  visits: { page: string; sessionId: string; createdAt: string }[];
  claps: { id: string; count: number }[];
};

export class MigrationError extends Error {}

export function blobReader(token: string): BlobReader {
  if (!token) throw new MigrationError("Missing BLOB_READ_WRITE_TOKEN");
  return {
    page: (prefix, cursor) => list({ token, prefix, cursor, limit: 1000, abortSignal: AbortSignal.timeout(30000) }),
    async read(pathname) {
      const result = await get(pathname, { token, access: "public", abortSignal: AbortSignal.timeout(30000) });
      if (result?.statusCode !== 200) throw new MigrationError("Missing Blob during export");
      return { body: await new Response(result.stream).text(), etag: result.blob.etag };
    },
  };
}

export async function inventory(reader: BlobReader) {
  const byPath = new Map<string, Item>();
  const counts: Record<string, number> = {};
  for (const prefix of prefixes) {
    counts[prefix] = 0;
    const seen = new Set<string>();
    let cursor: string | undefined;
    do {
      const result = await reader.page(prefix, cursor);
      if (typeof result.hasMore !== "boolean" || !Array.isArray(result.blobs)) {
        throw new MigrationError("Incomplete Blob listing");
      }
      for (const { pathname, etag, size } of result.blobs) {
        if (!pathname.startsWith(prefix)) throw new MigrationError("Unexpected Blob prefix");
        if (pathname.endsWith("/") && size === 0) continue; // Virtual folders.
        if (typeof etag !== "string" || !etag || byPath.has(pathname) ||
            !Number.isSafeInteger(size) || size <= 0 || size > 65536) {
          throw new MigrationError(`Invalid or duplicate object in ${prefix} at position ${counts[prefix] + 1}`);
        }
        byPath.set(pathname, { pathname, etag, size });
        counts[prefix]++;
      }
      cursor = result.hasMore ? result.cursor : undefined;
      if (result.hasMore && (typeof cursor !== "string" || !cursor || seen.has(cursor))) {
        throw new MigrationError("Invalid listing cursor");
      }
      if (cursor) seen.add(cursor);
    } while (cursor);
  }
  const items = Array.from(byPath.keys()).sort().map((path) => byPath.get(path)!);
  const digest = createHash("sha256").update(JSON.stringify(items)).digest("hex");
  return { items, summary: { counts, digest } };
}

function parseHistory(items: SavedItem[]): History {
  if (!Array.isArray(items) || !items.length) throw new MigrationError("No historical records found");
  const history: History = { notes: [], visits: [], claps: [] };
  const seen = new Set<string>();
  for (const [index, { pathname, body, size }] of items.entries()) {
    const invalid = new MigrationError(`Malformed or duplicate record at sorted position ${index + 1}`);
    if (seen.has(pathname) || Buffer.byteLength(body) !== size) throw invalid;
    seen.add(pathname);
    let obj: Record<string, unknown>;
    try {
      obj = JSON.parse(body);
    } catch {
      throw invalid;
    }
    if (!obj || typeof obj !== "object") throw invalid;
    const { id, author, message, createdAt, page, sessionId, count } = obj;
    if (pathname.startsWith(prefixes[2])) {
      if (typeof id !== "string" || !/^[a-z0-9_-]+$/.test(id) ||
          pathname !== `${prefixes[2]}${id}/count.json` ||
          typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) throw invalid;
      history.claps.push({ id, count });
      continue;
    }
    if (typeof createdAt !== "string" || !Number.isFinite(Date.parse(createdAt)) ||
        new Date(createdAt).toISOString() !== createdAt) throw invalid;
    if (pathname.startsWith(prefixes[0])) {
      if (typeof id !== "string" || !/^[\w-]+$/.test(id) || pathname !== `${prefixes[0]}${id}.json` ||
          typeof author !== "string" || !author.trim() || typeof message !== "string" || !message.trim()) throw invalid;
      history.notes.push({ id, author, message, createdAt });
    } else {
      if (typeof page !== "string" || !/^[a-z0-9/_-]+$/.test(page) ||
          typeof sessionId !== "string" || !/^[a-z0-9-]{1,64}$/.test(sessionId) ||
          pathname !== `${prefixes[1]}${page}/${sessionId}.json`) throw invalid;
      history.visits.push({ page, sessionId, createdAt });
    }
  }
  return history;
}

// Binary envelope: version, salt, nonce, GCM authentication tag, ciphertext.
const magic = Buffer.from("YBLOB01\n");

function key(secret: string, salt: Buffer) {
  if (secret.trim().length < 20) throw new MigrationError("BLOB_BACKUP_SECRET must have at least 20 characters");
  return scryptSync(secret, salt, 32, { N: 32768, maxmem: 64 * 1024 * 1024 });
}

export async function backup(reader: BlobReader, path: string, secret: string) {
  const salt = randomBytes(16);
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(secret, salt), nonce);
  const { items, summary } = await inventory(reader);
  const records: SavedItem[] = [];
  for (let i = 0; i < items.length; i += 8) {
    const batch = await Promise.all(items.slice(i, i + 8).map(async (item) => {
      const { body, etag } = await reader.read(item.pathname);
      // A public Blob can be stale in the CDN. A second listing catches writes during export.
      if (!etag || etag.replace(/^"|"$/g, "") !== item.etag.replace(/^"|"$/g, "")) {
        throw new MigrationError("Blob ETag mismatch. Stop writes and wait for the CDN to settle.");
      }
      return { ...item, body };
    }));
    records.push(...batch);
  }
  parseHistory(records);
  if ((await inventory(reader)).summary.digest !== summary.digest) {
    throw new MigrationError("Blob inventory changed during export");
  }
  const sealed = Buffer.concat([cipher.update(JSON.stringify(records), "utf8"), cipher.final()]);
  await writeFile(path, Buffer.concat([magic, salt, nonce, cipher.getAuthTag(), sealed]), { flag: "wx", mode: 0o600 });
  return summary;
}

export async function readBackup(path: string, secret: string): Promise<History> {
  const file = await readFile(path);
  if (!file.subarray(0, 8).equals(magic) || file.length <= 52) throw new MigrationError("Invalid backup header");
  const decipher = createDecipheriv("aes-256-gcm", key(secret, file.subarray(8, 24)), file.subarray(24, 36));
  decipher.setAuthTag(file.subarray(36, 52));
  let contents: Buffer;
  try {
    contents = Buffer.concat([decipher.update(file.subarray(52)), decipher.final()]);
  } catch {
    throw new MigrationError("Backup authentication failed. Check file integrity and BLOB_BACKUP_SECRET.");
  }
  return parseHistory(JSON.parse(contents.toString("utf8")));
}
