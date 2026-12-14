import { randomUUID } from "node:crypto";
import type { Client, Row } from "@libsql/client";
import type { GuestNote } from "@/types/portfolio";
import { hashSessionId } from "./client";

export class IdempotencyConflict extends Error {}

export async function projectTotals(db: Client) {
  const { rows } = await db.execute("SELECT project_id, total FROM project_stats");
  return Object.fromEntries(rows.map((row) => [String(row.project_id), Number(row.total)]));
}

export async function submitClaps(db: Client, projectId: string, batchId: string, amount: number) {
  // An AFTER INSERT trigger advances the total only for a new batch.
  // Reading in the same write transaction also handles a retry after a lost response.
  const [, result] = await db.batch([
    {
      sql: `INSERT INTO clap_batches (project_id, batch_id, amount, created_at)
            VALUES (?, ?, ?, ?) ON CONFLICT(project_id, batch_id) DO NOTHING`,
      args: [projectId, batchId, amount, new Date().toISOString()],
    },
    {
      sql: `SELECT total, amount FROM project_stats JOIN clap_batches USING(project_id)
            WHERE project_id = ? AND batch_id = ?`,
      args: [projectId, batchId],
    },
  ], "write");
  const row = result.rows[0];
  if (row.amount !== amount) throw new IdempotencyConflict();
  return { id: projectId, claps: Number(row.total) };
}

export async function recordVisit(db: Client, page: string, sessionId: string) {
  const [write, stats] = await db.batch([
    {
      sql: `INSERT INTO page_visits (page, session_hash, created_at)
            VALUES (?, ?, ?) ON CONFLICT(page, session_hash) DO NOTHING`,
      args: [page, hashSessionId(sessionId), new Date().toISOString()],
    },
    { sql: "SELECT total FROM page_stats WHERE page = ?", args: [page] },
  ], "write");
  return { page, count: Number(stats.rows[0].total), incremented: write.rowsAffected === 1 };
}

export async function visitCount(db: Client, page: string) {
  const result = await db.execute("SELECT total FROM page_stats WHERE page = ?", [page]);
  return { page, count: Number(result.rows[0].total) };
}

function noteFromRow(row: Row): GuestNote {
  return {
    id: String(row.id), author: String(row.author),
    message: String(row.message), createdAt: String(row.created_at),
  };
}

export async function submitNote(db: Client, requestId: string, author: string, message: string) {
  const [write, result] = await db.batch([
    {
      sql: `INSERT INTO guestbook_notes (id, request_id, author, message, created_at)
            VALUES (?, ?, ?, ?, ?) ON CONFLICT(request_id) DO NOTHING`,
      args: [randomUUID(), requestId, author, message, new Date().toISOString()],
    },
    {
      sql: "SELECT id, author, message, created_at FROM guestbook_notes WHERE request_id = ?",
      args: [requestId],
    },
  ], "write");
  const note = noteFromRow(result.rows[0]);
  if (note.author !== author || note.message !== message) throw new IdempotencyConflict();
  return { note, created: write.rowsAffected === 1 };
}

export type NoteCursor = [createdAt: string, id: string];

export async function listNotes(db: Client, limit: number, cursor?: NoteCursor) {
  const result = await db.execute({
    sql: `SELECT id, author, message, created_at FROM guestbook_notes
          ${cursor ? "WHERE (created_at, id) < (?, ?)" : ""}
          ORDER BY created_at DESC, id DESC LIMIT ?`,
    args: [...(cursor ?? []), limit + 1],
  });
  const items = result.rows.slice(0, limit).map(noteFromRow);
  const last = items.at(-1);
  const nextCursor = last && result.rows.length > limit
    ? Buffer.from(JSON.stringify([last.createdAt, last.id])).toString("base64url") : null;
  return { items, nextCursor };
}
