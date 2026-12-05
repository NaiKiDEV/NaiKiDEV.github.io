import type { VirtualClock } from "../../../figures/kit/tape/clock.ts";
import type { Card, Change } from "../client/web.ts";
import { LONG_POLL_HOLD_MS, SSE_PING_MS, SSE_RETRY_MS } from "./constants.ts";
import type { Conn } from "./net.ts";
import { applyChange, type Plan } from "./plan.ts";

export type Headers = Readonly<Record<string, string>>;

export interface Incoming {
  readonly path: string;
  readonly query: URLSearchParams;
  readonly headers: Headers;
}

export interface Outgoing {
  respond(status: number, headers: Headers, body: string): void;
  open(headers: Headers): void;
  write(text: string): void;
}

export interface Server {
  handle(conn: Conn, req: Incoming, out: Outgoing): void;
  socket(conn: Conn, push: (text: string) => void): (text: string) => void;
}

type Listener = (change: Change) => void;

const frame = (change: Change) => `id: ${change.id}\ndata: ${JSON.stringify(change)}\n\n`;

export function createServer(clock: VirtualClock, plan: Plan): Server {
  let version = plan.initial.version;
  let cards: readonly Card[] = plan.initial.cards;
  let published: readonly Change[] = [];
  let listeners: readonly Listener[] = [];

  for (const { at, change } of plan.changes) {
    clock.setTimeout(() => {
      version = change.id;
      cards = applyChange(cards, change);
      published = [...published, change];
      for (const listener of listeners) listener(change);
    }, at);
  }

  const since = (after: number) => published.filter((change) => change.id > after);

  function subscribe(listener: Listener): () => void {
    listeners = [...listeners, listener];
    return () => {
      listeners = listeners.filter((other) => other !== listener);
    };
  }

  function board(req: Incoming, out: Outgoing): void {
    const etag = `"v${version}"`;
    if (req.headers["If-None-Match"] === etag) out.respond(304, { ETag: etag }, "");
    else out.respond(200, { ETag: etag, "Content-Type": "application/json" }, JSON.stringify({ version, cards }));
  }

  function changes(conn: Conn, req: Incoming, out: Outgoing): void {
    const after = Number(req.query.get("after") ?? 0);
    const ready = since(after);
    const json = { "Content-Type": "application/json" };
    if (ready.length > 0) {
      out.respond(200, json, JSON.stringify({ changes: ready }));
      return;
    }
    const timer = clock.setTimeout(() => {
      stop();
      out.respond(204, {}, "");
    }, LONG_POLL_HOLD_MS);
    const stop = subscribe(() => {
      clock.clearTimeout(timer);
      stop();
      out.respond(200, json, JSON.stringify({ changes: since(after) }));
    });
    conn.onClientGone = () => {
      clock.clearTimeout(timer);
      stop();
    };
  }

  function stream(conn: Conn, req: Incoming, out: Outgoing): void {
    const after = Number(req.headers["Last-Event-ID"] ?? req.query.get("after") ?? 0);
    let ping = 0;
    const write = (text: string) => {
      clock.clearTimeout(ping);
      out.write(text);
      ping = clock.setTimeout(() => write("event: ping\ndata:\n\n"), SSE_PING_MS);
    };
    out.open({ "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
    write(`retry: ${SSE_RETRY_MS}\n\n`);
    for (const change of since(after)) write(frame(change));
    const stop = subscribe((change) => write(frame(change)));
    conn.onClientGone = () => {
      clock.clearTimeout(ping);
      stop();
    };
  }

  return {
    handle(conn, req, out) {
      if (req.path === "/board") board(req, out);
      else if (req.path === "/changes") changes(conn, req, out);
      else if (req.path === "/stream") stream(conn, req, out);
      else out.respond(404, {}, "");
    },
    socket(conn, push) {
      let stop: (() => void) | null = null;
      conn.onClientGone = () => stop?.();
      return (text) => {
        if (text === "ping") {
          push("pong");
          return;
        }
        const { after } = JSON.parse(text) as { after: number };
        stop?.();
        for (const change of since(after)) push(JSON.stringify(change));
        stop = subscribe((change) => push(JSON.stringify(change)));
      };
    },
  };
}
