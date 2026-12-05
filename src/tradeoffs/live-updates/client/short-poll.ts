import type { Board, Snapshot, Web } from "./web.ts";

const VISIBLE_MS = 5_000;
const HIDDEN_MS = 60_000;
const TIMEOUT_MS = 10_000;
const MAX_WAIT_MS = 60_000;

export function shortPoll({ fetch, setTimeout, clearTimeout, document }: Web, board: Board): void {
  let etag = "";
  let failures = 0;
  let timer = 0;
  let busy = false;

  async function poll(): Promise<void> {
    if (busy) return;
    busy = true;
    clearTimeout(timer);
    const controller = new AbortController();
    const abort = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await fetch("/board", {
        headers: etag ? { "If-None-Match": etag } : {},
        signal: controller.signal,
      });
      if (res.status === 200) {
        etag = res.headers.get("ETag") ?? "";
        board.replace((await res.json()) as Snapshot);
      } else if (res.status !== 304) {
        throw new Error(`HTTP ${res.status}`);
      }
      failures = 0;
    } catch {
      failures += 1;
    } finally {
      clearTimeout(abort);
      busy = false;
    }
    const wait = document.hidden ? HIDDEN_MS : VISIBLE_MS;
    timer = setTimeout(poll, Math.min(wait * 2 ** failures, MAX_WAIT_MS));
  }

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void poll();
  });
  void poll();
}
