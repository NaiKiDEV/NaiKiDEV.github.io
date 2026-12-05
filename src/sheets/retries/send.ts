const BASE_MS = 200;
const CAP_MS = 10_000;
const RETRYABLE = new Set([408, 429, 502, 503, 504]);

export async function send(url: string, init: RequestInit = {}, attempts = 5): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("Idempotency-Key", crypto.randomUUID());
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { ...init, headers });
      if (!RETRYABLE.has(res.status) || attempt >= attempts) return res;
      await sleep(wait(attempt, res.headers.get("Retry-After")), init.signal);
    } catch (error) {
      if (init.signal?.aborted || attempt >= attempts) throw error;
      await sleep(wait(attempt, null), init.signal);
    }
  }
}

function wait(attempt: number, retryAfter: string | null): number {
  if (retryAfter) {
    const seconds = Number(retryAfter);
    const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter) - Date.now();
    if (Number.isFinite(ms) && ms >= 0) return ms;
  }
  return Math.random() * Math.min(CAP_MS, BASE_MS * 2 ** attempt);
}

function sleep(ms: number, signal?: AbortSignal | null): Promise<void> {
  if (signal?.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
