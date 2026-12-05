import type { Batch, Board, Web } from "./web.ts";

const TIMEOUT_MS = 35_000;
const MAX_WAIT_MS = 30_000;

export function longPoll({ fetch, setTimeout, clearTimeout }: Web, board: Board): void {
  let failures = 0;

  async function next(): Promise<void> {
    const controller = new AbortController();
    const abort = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(`/changes?after=${board.version}`, { signal: controller.signal });
      if (res.status === 200) {
        board.apply(((await res.json()) as Batch).changes);
      } else if (res.status !== 204) {
        throw new Error(`HTTP ${res.status}`);
      }
      failures = 0;
    } catch {
      failures += 1;
    } finally {
      clearTimeout(abort);
    }
    setTimeout(next, failures === 0 ? 0 : Math.min(500 * 2 ** failures, MAX_WAIT_MS));
  }

  void next();
}
