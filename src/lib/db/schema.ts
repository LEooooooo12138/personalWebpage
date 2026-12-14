import type { Client, InStatement } from "@libsql/client";
import { getProjects } from "../portfolio-data";

export const visitPages = ["home", "skills", "experience", "projects", "lab"] as const;

// Append new versions only. Each version and its ledger entry commit together.
const migrations: readonly string[][] = [
  [
    `CREATE TABLE project_stats (
      project_id TEXT PRIMARY KEY NOT NULL,
      total INTEGER NOT NULL DEFAULT 0 CHECK(total >= 0)
    )`,
    `CREATE TABLE clap_batches (
      project_id TEXT NOT NULL REFERENCES project_stats(project_id),
      batch_id TEXT NOT NULL,
      amount INTEGER NOT NULL CHECK(typeof(amount) = 'integer' AND amount BETWEEN 1 AND 20),
      created_at TEXT NOT NULL,
      PRIMARY KEY(project_id, batch_id)
    )`,
    `CREATE TRIGGER count_claps AFTER INSERT ON clap_batches BEGIN
      UPDATE project_stats SET total = total + NEW.amount WHERE project_id = NEW.project_id;
    END`,
    `CREATE TABLE page_stats (
      page TEXT PRIMARY KEY NOT NULL,
      total INTEGER NOT NULL DEFAULT 0 CHECK(total >= 0)
    )`,
    `CREATE TABLE page_visits (
      page TEXT NOT NULL REFERENCES page_stats(page),
      session_hash TEXT NOT NULL, created_at TEXT NOT NULL,
      PRIMARY KEY(page, session_hash)
    )`,
    `CREATE TRIGGER count_visits AFTER INSERT ON page_visits BEGIN
      UPDATE page_stats SET total = total + 1 WHERE page = NEW.page;
    END`,
    `CREATE TABLE guestbook_notes (
      id TEXT PRIMARY KEY NOT NULL, request_id TEXT UNIQUE NOT NULL,
      author TEXT NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL
    )`,
    "CREATE INDEX note_order ON guestbook_notes(created_at DESC, id DESC)",
  ],
];

export async function migrate(db: Client): Promise<void> {
  if (db.protocol === "file") await db.execute("PRAGMA journal_mode = WAL");
  await db.execute("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)");
  const result = await db.execute("SELECT coalesce(max(version),0) AS version FROM schema_migrations");
  const current = Number(result.rows[0].version);
  if (current > migrations.length) throw new Error("Database is newer than this application");
  for (let i = current; i < migrations.length; i++) {
    await db.batch([
      ...migrations[i],
      { sql: "INSERT INTO schema_migrations VALUES (?, ?)", args: [i + 1, new Date().toISOString()] },
    ], "write");
  }

  // The catalog can grow independently of SQL migrations. Never reset existing totals.
  const seeds: InStatement[] = [
    ...getProjects("en").map(({ id }) => ({
      sql: "INSERT INTO project_stats(project_id) VALUES (?) ON CONFLICT DO NOTHING", args: [id],
    })),
    ...visitPages.map((page) => ({
      sql: "INSERT INTO page_stats(page) VALUES (?) ON CONFLICT DO NOTHING", args: [page],
    })),
  ];
  await db.batch(seeds, "write");
}
