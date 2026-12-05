import type { Board, Change, Web } from "./web.ts";

const PING_MS = 25_000;
const SILENCE_MS = 10_000;
const MAX_WAIT_MS = 30_000;

export function socket({ WebSocket, setTimeout, clearTimeout }: Web, board: Board): void {
  let failures = 0;

  function connect(): void {
    const ws = new WebSocket("/socket");
    let ping = 0;
    let deadline = setTimeout(retire, SILENCE_MS);

    function beat(): void {
      clearTimeout(ping);
      clearTimeout(deadline);
      ping = setTimeout(() => {
        ws.send("ping");
        deadline = setTimeout(retire, SILENCE_MS);
      }, PING_MS);
    }

    function retire(): void {
      clearTimeout(ping);
      clearTimeout(deadline);
      ws.onclose = null;
      ws.onmessage = null;
      ws.close();
      failures += 1;
      setTimeout(connect, Math.min(1_000 * 2 ** failures, MAX_WAIT_MS));
    }

    ws.onopen = () => {
      failures = 0;
      ws.send(JSON.stringify({ after: board.version }));
      beat();
    };
    ws.onmessage = (event: MessageEvent<string>) => {
      beat();
      if (event.data !== "pong") board.apply([JSON.parse(event.data) as Change]);
    };
    ws.onclose = retire;
  }

  connect();
}
