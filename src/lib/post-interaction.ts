const RETRY_DELAYS_MS = [250, 750];

type Interaction = { batchId: string; amount: number } |
  { requestId: string; author: string; message: string };

/** Retry only idempotent submissions. All attempts use the original ID and body. */
export async function postInteraction<T>(url: string, payload: Interaction): Promise<T> {
  const body = JSON.stringify(payload);
  for (let attempt = 0; ; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    let retryable = true;
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        signal: controller.signal,
        keepalive: true,
      });
      if (!response.ok) {
        retryable = response.status === 408 || response.status === 429 || response.status >= 500;
        throw new Error(`Submission failed (${response.status})`);
      }
      return await response.json();
    } catch (error) {
      if (!retryable || attempt >= RETRY_DELAYS_MS.length) throw error;
    } finally {
      clearTimeout(timer);
    }
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
  }
}
