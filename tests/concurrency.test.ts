import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { createClient, type Client } from "@libsql/client";
import { listNotes, projectTotals, visitCount } from "../src/lib/db/interactions";
import { migrate } from "../src/lib/db/schema";
import type { Results, Workload } from "./concurrency-worker";

const project = "personal-web-v3";

async function race(path: string) {
  const env = {
    NODE_ENV: "test" as const,
    INTERACTION_DB: "local",
    LOCAL_DB_PATH: path,
    VISIT_HMAC_KEY: randomBytes(32).toString("hex"),
  };
  // libSQL runs local statements synchronously. A process per connection avoids
  // serializing all operations on the test runner's JavaScript event loop.
  const children = Array.from({ length: 16 }, () => fork("tests/concurrency-worker.ts", {
    env, execArgv: ["--import", "tsx"], timeout: 45_000,
  }));
  let ready = 0;
  const jobs = children.map((child) => new Promise<Results>((resolve, reject) => {
    let result: Results | undefined;
    child.once("error", reject);
    child.on("message", (message: "ready" | Results) => {
      if (message !== "ready") {
        result = message;
      } else if (++ready === children.length) {
        children.forEach((worker, i) => worker.send({ project, group: i % 4 } satisfies Workload));
      }
    });
    child.once("exit", (code, signal) => {
      if (code === 0 && result) resolve(result);
      else reject(new Error(`Concurrency worker ${child.pid} exited without results (${signal ?? code})`));
    });
  }));
  try {
    return await Promise.all(jobs);
  } finally {
    for (const child of children) {
      if (child.exitCode === null && child.signalCode === null) child.kill();
    }
    await Promise.allSettled(jobs);
  }
}

async function checkState(db: Client) {
  assert.equal((await projectTotals(db))[project], 510);
  assert.equal((await visitCount(db, "home")).count, 100);
  const { items } = await listNotes(db, 20);
  assert.deepEqual(new Set(items.map(({ message }) => message)), new Set(Array.from({ length: 20 }, (_, i) => `Note ${i}`)));
  const counts = await db.execute(`
    SELECT (SELECT count(*) FROM clap_batches) AS batches,
           (SELECT count(*) FROM page_visits) AS visits,
           (SELECT count(*) FROM guestbook_notes) AS notes`);
  assert.deepEqual([counts.rows[0].batches, counts.rows[0].visits, counts.rows[0].notes], [100, 100, 20]);
}

test("16 WAL connections apply 880 submissions once per key and retain totals after rollback and restart", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "portfolio-concurrency-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "test.db");
  const url = pathToFileURL(path).href;
  const db = createClient({ url });
  try {
    await migrate(db);
    await db.execute("UPDATE project_stats SET total=10 WHERE project_id=?", [project]);
    const results = await race(path);
    assert.equal(results.reduce((n, result) => n + result.attempts, 0), 880);
    assert.equal(results.reduce((n, result) => n + result.newVisits, 0), 100);
    assert.equal(results.reduce((n, result) => n + result.newNotes, 0), 20);
    await checkState(db);

    // The first insert fires the counter trigger. The second violates the
    // amount constraint and must roll back both the new batch and its increment.
    const insert = "INSERT INTO clap_batches(project_id, batch_id, amount, created_at) VALUES (?, ?, ?, ?)";
    const now = new Date().toISOString();
    await assert.rejects(db.batch([
      { sql: insert, args: [project, "rollback-first", 5, now] },
      { sql: insert, args: [project, "rollback-fail", 21, now] },
    ], "write"), /CHECK|CONSTRAINT/);
    await checkState(db);
  } finally {
    db.close();
  }

  const reopened = createClient({ url });
  try {
    await checkState(reopened);
    await migrate(reopened);
    await migrate(reopened);
    await checkState(reopened);
    assert.equal((await reopened.execute("PRAGMA integrity_check")).rows[0][0], "ok");
  } finally {
    reopened.close();
  }
});
