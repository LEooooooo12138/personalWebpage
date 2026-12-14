import type { Client, InStatement, ResultSet } from "@libsql/client";
import { getProjects } from "../src/lib/portfolio-data";
import { visitPages } from "../src/lib/db/schema";
import { type History, MigrationError } from "./blob-migration-source";

type Row = (number | string)[];
type HashSession = (sessionId: string) => string;

function prepare(history: History, hashSession: HashSession) {
  const projects = new Map(getProjects("en").map(({ id }) => [id, 0]));
  for (const { id, count } of history.claps) {
    if (!projects.has(id)) throw new MigrationError("Unknown historical project. Reconcile project IDs first.");
    projects.set(id, count);
  }

  const pages = new Map<string, number>(visitPages.map((page) => [page, 0]));
  const visits = history.visits.map(({ page, sessionId, createdAt }) => {
    pages.set(page, (pages.get(page) ?? 0) + 1);
    return [page, hashSession(sessionId), createdAt];
  });
  const notes = history.notes.map(({ id, author, message, createdAt }) =>
    [id, `blob:${id}`, author, message, createdAt]);

  return {
    projects: [...projects],
    pages: [...pages],
    visits,
    notes,
    summary: { claps: Object.fromEntries(projects), visits: visits.length, notes: notes.length, pages: pages.size },
  };
}

type Expected = ReturnType<typeof prepare>;

// Fixed column order allows field-by-field comparison including timestamps and hashes.
// Compare inside the same transaction as the inserts, before any changes are committed.
const checks = [
  "SELECT project_id,total FROM project_stats",
  "SELECT page,total FROM page_stats",
  "SELECT page,session_hash,created_at FROM page_visits",
  "SELECT id,request_id,author,message,created_at FROM guestbook_notes",
  "SELECT COUNT(*) FROM clap_batches",
];

function compare(results: ResultSet[], expected: Expected) {
  for (const [i, key] of (["projects", "pages", "visits", "notes"] as const).entries()) {
    const result = results[i];
    const remaining = new Set(expected[key].map((row) => JSON.stringify(row)));
    for (const row of result.rows) {
      if (!remaining.delete(JSON.stringify(result.columns.map((column) => row[column])))) {
        throw new MigrationError(`Target ${key} differ from backup. Refusing to merge or overwrite.`);
      }
    }
    if (remaining.size) throw new MigrationError(`Missing ${key} in target. Check schema, data and session key.`);
  }
  if (results[4].rows[0][0] !== 0) throw new MigrationError("Target contains live clap batches.");
}

// Only internal SQL literals are interpolated. Keep each statement below 999 parameters.
function inserts(into: string, rows: Row[]): InStatement[] {
  const statements: InStatement[] = [];
  for (let i = 0; i < rows.length; i += 150) {
    const chunk = rows.slice(i, i + 150);
    const values = chunk.map((row) => `(${row.map(() => "?").join(",")})`).join(",");
    statements.push({ sql: `INSERT INTO ${into} VALUES ${values}`, args: chunk.flat() });
  }
  return statements;
}

function writes(data: Expected): InStatement[] {
  return [
    ...data.projects.map(([id, count]) => ({
      sql: "UPDATE project_stats SET total = ? WHERE project_id = ? AND total = 0",
      args: [count, id],
    })),
    ...inserts("page_stats (page, total)", data.pages
      .filter(([page]) => !visitPages.some((seed) => seed === page))
      .map(([page]) => [page, 0])),
    // The schema's INSERT trigger maintains page_stats. Never add a second baseline.
    ...inserts("page_visits (page, session_hash, created_at)", data.visits),
    ...inserts("guestbook_notes (id, request_id, author, message, created_at)", data.notes),
  ];
}

export async function verifyHistory(db: Client, history: History, hashSession: HashSession) {
  const data = prepare(history, hashSession);
  compare(await db.batch(checks, "read"), data);
  return data.summary;
}

export async function importHistory(db: Client, history: History, hashSession: HashSession) {
  const data = prepare(history, hashSession);
  const statements = writes(data);
  const tx = await db.transaction("write");
  try {
    const result = await tx.execute(`
      SELECT EXISTS (SELECT 1 FROM project_stats WHERE total <> 0)
          OR EXISTS (SELECT 1 FROM page_stats WHERE total <> 0)
          OR EXISTS (SELECT 1 FROM clap_batches)
          OR EXISTS (SELECT 1 FROM page_visits)
          OR EXISTS (SELECT 1 FROM guestbook_notes) AS occupied`);
    const occupied = result.rows[0].occupied !== 0;
    // Occupied destinations are only accepted if already identical, never topped up.
    const results = await tx.batch(occupied ? checks : [...statements, ...checks]);
    compare(results.slice(-checks.length), data);
    await tx.commit();
    return { imported: !occupied, ...data.summary };
  } finally {
    tx.close(); // Rolls back on any failure, including a failed comparison.
  }
}
