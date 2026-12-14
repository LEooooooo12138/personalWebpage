import assert from "node:assert/strict";
import test from "node:test";
import { createClapQueue, type ClapBatch } from "../src/lib/clap-queue";
import { postInteraction } from "../src/lib/post-interaction";

function testSession() {
  const values = new Map<string, string>();
  return {
    key: "project_claps_confirmed:demo",
    storage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
    },
  };
}

test("session restores only acknowledged totals after a valid count response", async () => {
  const session = testSession();
  const queue = createClapQueue(async () => 11, false, session);
  queue.receiveCount(10);
  queue.add();
  queue.flush();
  assert.equal(session.storage.getItem(session.key), null);
  await Promise.resolve();
  assert.equal(session.storage.getItem(session.key), "11");

  const reloaded = createClapQueue(async () => 12, true, session);
  // With a 503 there is no receiveCount call. Stored history alone must not fill the placeholder.
  assert.equal(reloaded.getSnapshot().confirmed, null);
  reloaded.receiveCount(NaN);
  assert.equal(reloaded.getSnapshot().confirmed, null);
  reloaded.receiveCount(10);
  assert.equal(reloaded.getSnapshot().confirmed, 11);
  reloaded.receiveCount(15);
  assert.equal(reloaded.getSnapshot().confirmed, 15);
  assert.equal(session.storage.getItem(session.key), "11");
});

test("pagehide sends only unsent claps once and resumes serial delivery after restoration", async () => {
  const session = testSession();
  const sends: { batch: ClapBatch; confirm: (count: number) => void }[] = [];
  const queue = createClapQueue((batch) => new Promise((confirm) => sends.push({ batch, confirm })), false, session);
  queue.add();
  queue.flush();
  for (let i = 0; i < 23; i++) queue.add();
  assert.equal(sends.length, 1);
  queue.flushOnPageHide();
  queue.flushOnPageHide();
  assert.deepEqual(sends.map(({ batch }) => batch.amount), [1, 20, 3]);
  assert.equal(new Set(sends.map(({ batch }) => batch.batchId)).size, 3);
  assert.equal(queue.getSnapshot().pending, 24);

  queue.add();
  queue.flush();
  sends[2].confirm(24);
  sends[0].confirm(1);
  await Promise.resolve();
  assert.equal(sends.length, 3);
  sends[1].confirm(21);
  await Promise.resolve();
  assert.equal(session.storage.getItem(session.key), "24");
  assert.equal(queue.getSnapshot().confirmed, 24);
  assert.equal(queue.getSnapshot().pending, 1);
  assert.deepEqual(sends.map(({ batch }) => batch.amount), [1, 20, 3, 1]);
  sends[3].confirm(25);
  await Promise.resolve();
  assert.equal(queue.getSnapshot().pending, 0);
  assert.equal(queue.getSnapshot().confirmed, 25);
});

test("released claps serialize by project and stale reads never replace confirmations", async () => {
  const sends: { batch: ClapBatch; confirm: (count: number) => void }[] = [];
  const queue = createClapQueue((batch) => new Promise((confirm) => sends.push({ batch, confirm })));
  queue.receiveCount(10);
  queue.add();
  queue.add();
  queue.flush();
  queue.add();
  queue.flush();
  queue.flush();
  queue.receiveCount(12);
  assert.equal(sends.length, 1);
  assert.equal(sends[0].batch.amount, 2);
  assert.equal(queue.getSnapshot().confirmed, 10);
  assert.equal(queue.getSnapshot().pending, 3);

  sends[0].confirm(12);
  await Promise.resolve();
  assert.equal(sends.length, 2);
  assert.notEqual(sends[0].batch.batchId, sends[1].batch.batchId);
  assert.equal(sends[1].batch.amount, 1);
  assert.equal(queue.getSnapshot().confirmed, 12);
  assert.equal(queue.getSnapshot().pending, 1);
  sends[1].confirm(13);
  await Promise.resolve();
  queue.receiveCount(10);
  assert.deepEqual(queue.getSnapshot(), { confirmed: 13, pending: 0, clapped: true, failed: false });
});

test("a hold flushes at one second or twenty claps and never resends on release", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const amounts: number[] = [];
  const queue = createClapQueue(async ({ amount }) => {
    amounts.push(amount);
    return amount;
  });
  queue.add();
  t.mock.timers.tick(999);
  queue.add();
  assert.deepEqual(amounts, []);
  t.mock.timers.tick(1);
  assert.deepEqual(amounts, [2]);
  await Promise.resolve();
  for (let i = 0; i < 20; i++) queue.add();
  assert.deepEqual(amounts, [2, 20]);
  queue.flush();
  t.mock.timers.tick(1000);
  await Promise.resolve();
  assert.deepEqual(amounts, [2, 20]);
});

test("a failed batch clears only its own pending count and allows more claps", async () => {
  let first = true;
  const queue = createClapQueue(async () => {
    if (first) {
      first = false;
      throw new Error("Network unavailable");
    }
    return 11;
  });
  queue.receiveCount(10);
  queue.add();
  queue.flush();
  queue.add();
  await Promise.resolve();
  assert.deepEqual(queue.getSnapshot(), { confirmed: 10, pending: 1, clapped: false, failed: true });
  queue.flush();
  await Promise.resolve();
  assert.equal(queue.getSnapshot().confirmed, 11);
  assert.equal(queue.getSnapshot().pending, 0);
});

test("transient failures get at most two retries with the same request body", async (t) => {
  const bodies: unknown[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, options: RequestInit) => {
    bodies.push(options.body);
    if (bodies.length === 1) throw new TypeError("Lost response");
    return new Response(null, { status: 503 });
  });
  const batch = { amount: 4, batchId: crypto.randomUUID() };
  await assert.rejects(postInteraction("/api/projects/p/clap", batch), /503/);
  assert.deepEqual(bodies, Array(3).fill(JSON.stringify(batch)));
});

test("a duplicate ID with conflicting content is never retried", async (t) => {
  const request = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 409 }));
  await assert.rejects(postInteraction("/api/guestbook", {
    requestId: crypto.randomUUID(), author: "Visitor", message: "Hello",
  }), /409/);
  assert.equal(request.mock.callCount(), 1);
});
