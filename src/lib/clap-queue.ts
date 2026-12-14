export type ClapBatch = { amount: number; batchId: string };
export type ClapSnapshot = {
  confirmed: number | null;
  pending: number;
  clapped: boolean;
  failed: boolean;
};

const BATCH_LIMIT = 20;
const BATCH_DELAY_MS = 1000;

type ClapSession = {
  key: string;
  storage: Pick<Storage, "getItem" | "setItem">;
};

export const emptyClaps: ClapSnapshot = {
  confirmed: null, pending: 0, clapped: false, failed: false,
};

/** One queue per project. Released batches wait for the previous acknowledgement. */
export function createClapQueue(
  send: (batch: ClapBatch) => Promise<number>,
  previouslyClapped = false,
  session?: ClapSession,
) {
  let snapshot = { ...emptyClaps, clapped: previouslyClapped };
  const listeners = new Set<() => void>();
  let staged = 0;
  let ready = 0;
  let inFlight = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  // A cached GET may lag an acknowledged POST. Never restore an unconfirmed click,
  // or turn an unavailable GET into a count purely from the session cache.
  function acknowledgedTotal() {
    try {
      const saved = Number(session?.storage.getItem(session.key));
      return Number.isSafeInteger(saved) && saved >= 0 ? saved : 0;
    } catch {
      return 0;
    }
  }

  function update(changes: Partial<ClapSnapshot>) {
    snapshot = { ...snapshot, ...changes };
    listeners.forEach((notify) => notify());
  }

  async function sendNext() {
    // Claim before awaiting so an unload flush cannot resubmit a pending request.
    const amount = Math.min(ready, BATCH_LIMIT);
    ready -= amount;
    inFlight++;
    try {
      const total = await send({ amount, batchId: crypto.randomUUID() });
      const acknowledged = Math.max(total, acknowledgedTotal());
      try {
        session?.storage.setItem(session.key, String(acknowledged));
      } catch { /* An unavailable browser cache must not invalidate the POST. */ }
      update({
        confirmed: Math.max(snapshot.confirmed ?? 0, acknowledged),
        pending: snapshot.pending - amount,
        clapped: true,
      });
    } catch {
      update({ pending: snapshot.pending - amount, failed: true });
    } finally {
      inFlight--;
      if (!inFlight && ready > 0) void sendNext();
    }
  }

  function flush() {
    if (!staged) return;
    clearTimeout(timer);
    ready += staged;
    staged = 0;
    if (!inFlight) void sendNext();
  }

  function flushOnPageHide() {
    flush();
    // On pagehide the document may disappear before the first response arrives.
    // Hand all unsent batches to keepalive now. Normal releases stay serialized.
    while (ready > 0) void sendNext();
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getSnapshot: () => snapshot,
    receiveCount(count: number) {
      // An in-flight POST may already be included in a concurrent GET.
      if (inFlight || !Number.isSafeInteger(count) || count < 0) return;
      const confirmed = Math.max(count, acknowledgedTotal());
      if (snapshot.confirmed === null || confirmed > snapshot.confirmed) update({ confirmed });
    },
    add() {
      if (!staged) timer = setTimeout(flush, BATCH_DELAY_MS);
      staged++;
      update({ pending: snapshot.pending + 1, failed: snapshot.failed && snapshot.pending > 0 });
      if (staged === BATCH_LIMIT) flush();
    },
    flush,
    flushOnPageHide,
  };
}
