import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { mkdtemp, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { createClient } from "@libsql/client";
import { migrate, visitPages } from "../src/lib/db/schema";
import { importHistory, verifyHistory } from "../scripts/blob-migration-import";
import { backup, inventory, readBackup, type BlobReader } from "../scripts/blob-migration-source";

const secret = randomBytes(32).toString("hex");
const hash = (session: string) => createHmac("sha256", secret).update(session).digest("hex");
const when = "2026-02-15T04:23:12.345Z";
const note = { id: "note-1", message: "离线演练 🧪", author: "Tester", createdAt: when };
const clap = { id: "personal-web-v3", count: 23 };

function fixture(count = 3): BlobReader {
  const records = new Map([
    ["guestbook/notes/note-1.json", JSON.stringify(note)],
    ["claps/projects/personal-web-v3/count.json", JSON.stringify(clap)],
  ]);
  for (let i = 0; i < count; i++) {
    const sessionId = `session-${i}`;
    const page = i === 0 ? "other" : "home";
    records.set(`visits/pages/${page}/${sessionId}.json`, JSON.stringify({ page, sessionId, createdAt: when }));
  }
  return {
    async page(prefix, cursor = "0") {
      const paths = [...records.keys()].filter((path) => path.startsWith(prefix));
      const start = Number(cursor);
      const next = start + 1000;
      const blobs = paths.slice(start, next).map((pathname) => ({
        pathname, etag: "e1", size: Buffer.byteLength(records.get(pathname)!),
      }));
      return { blobs, hasMore: next < paths.length, cursor: String(next) };
    },
    async read(path) {
      return { body: records.get(path)!, etag: '"e1"' };
    },
  };
}

async function scratch(t: TestContext) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "history-test-")));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return { file: join(dir, "history.enc"), dbPath: join(dir, "test.db") };
}

test("reads all pages, exports encrypted create-only backups and rejects tampering", async (t) => {
  const { file } = await scratch(t);
  const reader = fixture(1001);
  const summary = await backup(reader, file, secret);
  assert.equal(summary.counts["visits/pages/"], 1001);
  assert.equal((await stat(file)).mode & 0o077, 0);
  const raw = await readFile(file);
  assert.equal(raw.includes(note.message), false);
  assert.equal(raw.includes("session-1"), false);
  const data = await readBackup(file, secret);
  assert.equal(data.visits.length, 1001);
  assert.deepEqual(data.notes, [note]);
  assert.deepEqual(data.claps, [clap]);
  await assert.rejects(backup(reader, file, secret), { code: "EEXIST" });
  await assert.rejects(readBackup(file, secret + "typo"), /authentication/);
  raw[raw.length - 1] ^= 1;
  await writeFile(file, raw);
  await assert.rejects(readBackup(file, secret), /authentication/);
});

test("rejects broken pagination, invalid JSON, stale ETags and changes during capture", async (t) => {
  const { file } = await scratch(t);
  const reader = fixture();
  await assert.rejects(inventory({ ...reader, page: async () => ({ blobs: [], hasMore: true, cursor: "stuck" }) }), /cursor/);
  await assert.rejects(inventory({ ...reader, async page(prefix) {
    const { blobs } = await reader.page(prefix);
    return { blobs: [...blobs, ...blobs], hasMore: false };
  } }), /duplicate/);
  await assert.rejects(backup({ ...reader, async read(path) {
    const { body, etag } = await reader.read(path);
    return { body: body.replace("{", "!"), etag };
  } }, file, secret), /Malformed/);
  await assert.rejects(backup({ ...reader, read: async () => ({ body: "{}", etag: "e2" }) }, file, secret), /ETag/);
  let scans = 0;
  await assert.rejects(backup({
    ...reader,
    async page(prefix, cursor) {
      const page = await reader.page(prefix, cursor);
      if (prefix === "guestbook/notes/" && ++scans === 2) page.blobs[0].etag = "updated";
      return page;
    },
  }, file, secret), /inventory changed/);
  await assert.rejects(stat(file), { code: "ENOENT" });
});

test("imports a full snapshot exactly once, hashes sessions, verifies fields and protects live data", async (t) => {
  const { file, dbPath } = await scratch(t);
  const db = createClient({ url: "file:" + dbPath });
  t.after(() => db.close());
  await migrate(db);
  await backup(fixture(1001), file, secret);
  const data = await readBackup(file, secret);
  const first = await importHistory(db, data, hash);
  assert.equal(first.imported, true);
  assert.equal(first.claps[clap.id], clap.count);
  assert.equal((await importHistory(db, data, hash)).imported, false);
  assert.equal((await verifyHistory(db, data, hash)).visits, 1001);
  assert.equal((await db.execute("SELECT total FROM page_stats WHERE page = 'home'")).rows[0].total, 1000);
  assert.equal((await db.execute("SELECT session_hash FROM page_visits WHERE page = 'other'")).rows[0].session_hash, hash("session-0"));
  await assert.rejects(verifyHistory(db, data, () => "wrong-key"), /visits/);
  await db.execute("UPDATE guestbook_notes SET message = 'edited'");
  await assert.rejects(verifyHistory(db, data, hash), /notes/);
  await db.execute("UPDATE project_stats SET total = total + 1 WHERE project_id = 'personal-web-v3'");
  await assert.rejects(importHistory(db, data, hash), /Refusing/);
  assert.equal((await db.execute("SELECT total FROM project_stats WHERE project_id = 'personal-web-v3'")).rows[0].total, 24);
});

test("failed inserts roll back earlier counter changes", async (t) => {
  const { file, dbPath } = await scratch(t);
  const db = createClient({ url: "file:" + dbPath });
  t.after(() => db.close());
  await migrate(db);
  await backup(fixture(), file, secret);
  const data = await readBackup(file, secret);
  await assert.rejects(importHistory(db, data, () => hash("collision")), /UNIQUE|CONSTRAINT/);
  assert.equal((await db.execute("SELECT SUM(total) FROM project_stats")).rows[0][0], 0);
  assert.equal((await db.execute("SELECT COUNT(*) FROM page_visits")).rows[0][0], 0);
  assert.equal((await db.execute("SELECT COUNT(*) FROM page_stats")).rows[0][0], visitPages.length);
  await db.execute("DROP TRIGGER count_visits");
  await assert.rejects(importHistory(db, data, hash), /pages/);
  assert.equal((await db.execute("SELECT COUNT(*) FROM guestbook_notes")).rows[0][0], 0);
});

test("CLI simulates offline, requires the exact destination, and supports read-only verification", async (t) => {
  const { file, dbPath } = await scratch(t);
  await backup(fixture(), file, secret);
  const cli = (...args: string[]) => spawnSync(process.execPath,
    ["--import", "tsx", "scripts/blob-migration.ts", ...args], {
      encoding: "utf8",
      env: {
        NODE_ENV: "test", INTERACTION_DB: "local", LOCAL_DB_PATH: dbPath,
        VISIT_HMAC_KEY: secret, BLOB_BACKUP_SECRET: secret,
      },
    });
  const simulation = cli("dry-run", file);
  assert.equal(simulation.status, 0, simulation.stderr);
  assert.equal(JSON.parse(simulation.stdout).dryRun, true);
  await assert.rejects(stat(dbPath), { code: "ENOENT" });
  const db = createClient({ url: "file:" + dbPath });
  try { await migrate(db); } finally { db.close(); }
  assert.equal(cli("import", file).status, 1);
  assert.equal(cli("import", file, "--target", dbPath + ".wrong").status, 1);
  assert.equal(cli("verify", file, "--target", dbPath).status, 1);
  const result = cli("import", file, "--target", dbPath);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).imported, true);
  assert.equal(cli("verify", file, "--target", dbPath).status, 0);
});
