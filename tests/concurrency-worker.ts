import assert from "node:assert/strict";
import { once } from "node:events";
import { openDatabase } from "../src/lib/db/client";
import { recordVisit, submitClaps, submitNote } from "../src/lib/db/interactions";

export type Workload = { project: string; group: number };
export type Results = { attempts: number; newVisits: number; newNotes: number };

async function run() {
  if (!process.send || process.env.INTERACTION_DB !== "local") throw new Error("Local test worker only");
  const db = openDatabase();
  try {
    assert.equal((await db.execute("PRAGMA journal_mode")).rows[0][0], "wal");
    const start = once(process, "message");
    process.send("ready");
    const [work] = await start as [Workload];
    const result: Results = { attempts: 0, newVisits: 0, newNotes: 0 };

    // Four independent processes receive each group and race on the same keys.
    for (let i = work.group; i < 100; i += 4) {
      const clap = await submitClaps(db, work.project, `batch-${i}`, 5);
      assert(clap.claps >= 15 && clap.claps <= 510 && clap.claps % 5 === 0);
      const visit = await recordVisit(db, "home", `session-${i}`);
      result.attempts += 2;
      result.newVisits += Number(visit.incremented);
      if (i < 20) {
        const { created, note } = await submitNote(db, `request-${i}`, "Visitor", `Note ${i}`);
        assert.equal(note.message, `Note ${i}`);
        result.attempts++;
        result.newNotes += Number(created);
      }
    }
    process.send(result);
  } finally {
    db.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
