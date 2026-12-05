import type { Board, Change, Web } from "./web.ts";

const SILENCE_MS = 45_000;
const MAX_WAIT_MS = 30_000;

export function serverSent({ EventSource, setTimeout, clearTimeout }: Web, board: Board): void {
  let source: EventSource | null = null;
  let watchdog = 0;
  let failures = 0;

  function heard(): void {
    clearTimeout(watchdog);
    watchdog = setTimeout(restart, SILENCE_MS);
  }

  function open(): void {
    source = new EventSource(`/stream?after=${board.version}`);
    source.onopen = () => {
      failures = 0;
      heard();
    };
    source.addEventListener("ping", heard);
    source.onmessage = (event: MessageEvent<string>) => {
      heard();
      board.apply([JSON.parse(event.data) as Change]);
    };
    source.onerror = () => {
      if (source?.readyState === EventSource.CLOSED) restart();
    };
    heard();
  }

  function restart(): void {
    clearTimeout(watchdog);
    source?.close();
    failures += 1;
    setTimeout(open, Math.min(1_000 * 2 ** failures, MAX_WAIT_MS));
  }

  open();
}
