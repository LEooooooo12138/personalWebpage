import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { GET as list, POST as post } from "../src/app/api/guestbook/route";
import { GET as totals } from "../src/app/api/projects/claps/route";
import { GET as projects } from "../src/app/api/projects/route";
import { POST as clap } from "../src/app/api/projects/[id]/clap/route";
import { GET as visits, POST as visit } from "../src/app/api/visits/route";
import { database, hashSessionId, openDatabase } from "../src/lib/db/client";
import { migrate } from "../src/lib/db/schema";
import { getProjects } from "../src/lib/portfolio-data";

const get = (query = "") => new Request("https://example.test/" + query);
const body = (payload: unknown) => new Request(get(), { method: "POST", body: JSON.stringify(payload) });
const id = getProjects("en")[0].id;
const context = { params: Promise.resolve({ id }) };

test("interaction handlers in an isolated database", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "interactions-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  // Node runs this file in its own process. Never inherit a remote DB in a test.
  delete process.env.TURSO_DATABASE_URL;
  delete process.env.TURSO_AUTH_TOKEN;
  Object.assign(process.env, {
    VERCEL: "1", VERCEL_ENV: "preview", INTERACTION_DB: "local",
    LOCAL_DB_PATH: join(dir, "test.db"), VISIT_HMAC_KEY: randomBytes(32).toString("hex"),
  });
  await t.test("hosted instances never fall back to local files, Blob or empty counters", async () => {
    assert.throws(openDatabase);
    process.env.INTERACTION_DB = "turso";
    for (const response of [await totals(), await visit(body({ sessionId: "visitor" })),
      await post(body({ message: "unavailable" })), await clap(body({}), context)]) {
      assert.equal(response.status, 503);
      assert.match(response.headers.get("cache-control")!, /no-store/);
      assert.deepEqual(await response.json(), { error: "Interaction service temporarily unavailable." });
    }
  });
  await t.test("input is checked before touching storage", async () => {
    for (const amount of [-1, 0, 1.25, 21, null, "5", true]) {
      assert.equal((await clap(body({ amount }), context)).status, 400);
    }
    assert.equal((await clap(body({}), { params: Promise.resolve({ id: "missing" }) })).status, 404);
    assert.equal((await clap(body({ batchId: "" }), context)).status, 400);
    for (const payload of [null, [], {}, { message: "  " }, { message: "x".repeat(161) },
      { message: "a", author: 1 }, { message: "b", requestId: "bad id" }]) {
      assert.equal((await post(body(payload))).status, 400);
    }
    for (const query of ["?limit=0", "?limit=101", "?cursor=xyz", "?limit=1.2"]) {
      assert.equal((await list(get(query))).status, 400);
    }
    assert.equal((await visits(get("?page=bad"))).status, 400);
    assert.equal((await visit(body({ sessionId: "a/b" }))).status, 400);
  });

  delete process.env.VERCEL;
  delete process.env.VERCEL_ENV;
  process.env.INTERACTION_DB = "local";
  const db = database();
  try {
    await migrate(db);
    await t.test("a clap batch advances once, old callers and localized totals agree", async () => {
      const batchId = "retry-1";
      for (let i = 0; i < 2; i++) {
        const result = await clap(body({ batchId, amount: 20 }), context);
        assert.deepEqual(await result.json(), { id, claps: 20 });
        assert.match(result.headers.get("cache-control")!, /no-store/);
      }
      assert.equal((await clap(body({ batchId, amount: 3 }), context)).status, 409);
      assert.deepEqual(await (await clap(body({}), context)).json(), { id, claps: 21 });
      const response = await totals();
      assert.match(response.headers.get("cache-control")!, /s-maxage=20/);
      assert.equal((await response.json())[id], 21);
      const localized = await (await projects(get("?lang=zh"))).json();
      assert.equal(localized[0].title, getProjects("zh")[0].title);
      assert.equal(localized[0].claps, 21);
    });
    await t.test("sessions deduplicate per page, with only an HMAC stored", async () => {
      const sessionId = "Visitor-01";
      for (const incremented of [true, false]) {
        const response = await visit(body({ sessionId: incremented ? sessionId : sessionId.toLowerCase() }));
        assert.deepEqual(await response.json(), { page: "home", count: 1, incremented });
        assert.match(response.headers.get("cache-control")!, /no-store/);
      }
      assert.deepEqual(await (await visits(get())).json(), { page: "home", count: 1 });
      assert.equal((await (await visit(body({ page: "lab", sessionId }))).json()).incremented, true);
      const stored = await db.execute("SELECT * FROM page_visits");
      assert.equal(stored.rows[0].session_hash, hashSessionId(sessionId));
      assert(!JSON.stringify(stored.rows).toLowerCase().includes(sessionId.toLowerCase()));
    });
    await t.test("notes deduplicate, reject changed retries and page through tied timestamps", async () => {
      const first = { requestId: "r1", message: "  hello  " };
      const created = await post(body(first));
      assert.equal(created.status, 201);
      const note = await created.json();
      assert.equal(note.author, "Anonymous");
      assert.equal(note.message, "hello");
      assert.equal(note.requestId, undefined);
      const replay = await post(body(first));
      assert.equal(replay.status, 200);
      assert.deepEqual(await replay.json(), note);
      assert.equal((await post(body({ ...first, message: "changed" }))).status, 409);
      for (const message of ["second", "third"]) await post(body({ message }));
      await db.execute("UPDATE guestbook_notes SET created_at='2026-01-01T00:00:00.000Z'");
      const old = await (await list(get())).json();
      assert.equal(old.length, 3);
      const p1 = await (await list(get("?limit=2"))).json();
      assert.equal(p1.items.length, 2);
      const p2 = await (await list(get("?cursor=" + p1.nextCursor))).json();
      assert.deepEqual([...p1.items, ...p2.items], old);
      assert.equal(p2.nextCursor, null);
    });
  } finally {
    db.close();
  }
});
