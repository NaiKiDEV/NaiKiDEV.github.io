import type { VirtualClock } from "../../../figures/kit/tape/clock.ts";
import type { Web } from "../client/web.ts";
import {
  CHUNK_BYTES,
  EMPTY_RESPONSE_BYTES,
  REQUEST_HEADER_BYTES,
  RESPONSE_HEADER_BYTES,
  RTT_MS,
  UPGRADE_REQUEST_BYTES,
  UPGRADE_RESPONSE_BYTES,
  WS_CLIENT_FRAME_BYTES,
  WS_CLOSE_BYTES,
} from "./constants.ts";
import type { Label, Log, WireHandle } from "./log.ts";
import type { Conn, Net } from "./net.ts";
import type { Plan } from "./plan.ts";
import type { Headers, Incoming, Outgoing, Server } from "./server.ts";

export interface BrowserOptions {
  readonly clock: VirtualClock;
  readonly net: Net;
  readonly server: Server;
  readonly log: Log;
  readonly plan: Plan;
}

type Handler = ((event: unknown) => void) | null;

const ORIGIN = "https://board.example";

const headerBytes = (headers: Headers) =>
  Object.entries(headers).reduce((sum, [name, value]) => sum + name.length + value.length + 4, 0);

const requestBytes = (path: string, headers: Headers) => REQUEST_HEADER_BYTES + path.length + headerBytes(headers);

const responseBytes = (status: number, headers: Headers, body: string) =>
  status === 200 ? RESPONSE_HEADER_BYTES + headerBytes(headers) + body.length : EMPTY_RESPONSE_BYTES;

function incoming(target: string, headers: Headers): Incoming {
  const url = new URL(target, ORIGIN);
  return { path: url.pathname, query: url.searchParams, headers };
}

function response(status: number, headers: Headers, body: string): Response {
  const lower = new Map(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]));
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: (name: string) => lower.get(name.toLowerCase()) ?? null },
    json: async () => JSON.parse(body) as unknown,
  } as unknown as Response;
}

const nothing = () => {};

function eventLabel(text: string): Label {
  const id = /^id: (\d+)$/m.exec(text);
  if (id) return { note: "change", change: Number(id[1]) };
  return { note: text.startsWith("event: ping") ? "ping" : "retry" };
}

const frameLabel = (text: string): Label =>
  text === "pong" ? { note: "pong" } : { note: "change", change: (JSON.parse(text) as { id: number }).id };

export function createWeb({ clock, net, server, log, plan }: BrowserOptions): Web {
  const connect = (use: (conn: Conn) => void) => {
    const pooled = net.take();
    if (pooled) use(pooled);
    else void net.dial().then(use);
  };

  function fakeFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const target = String(input);
    const headers = (init?.headers ?? {}) as Headers;
    const signal = init?.signal ?? null;
    const wire = log.begin("request");
    return new Promise<Response>((resolve, reject) => {
      let conn: Conn | null = null;
      let done = false;
      const fail = (outcome: "cut" | "lost", error: Error) => {
        if (done) return;
        done = true;
        wire.end(outcome);
        reject(error);
      };
      signal?.addEventListener(
        "abort",
        () => {
          if (conn) net.close(conn);
          fail("lost", new DOMException("The operation was aborted.", "AbortError"));
        },
        { once: true },
      );
      connect((c) => {
        if (done) {
          net.close(c);
          return;
        }
        conn = c;
        wire.use(c.id);
        c.onCut = () => fail("cut", new TypeError("Failed to fetch"));
        const out: Outgoing = {
          respond(status, resHeaders, body) {
            const note = status === 200 ? "changes" : status < 400 ? "empty" : "refused";
            net.send(c, "down", responseBytes(status, resHeaders, body), { note, wire, status }, () => {
              if (done) return;
              done = true;
              wire.end(status === 200 ? "data" : status < 400 ? "empty" : "refused");
              net.give(c);
              resolve(response(status, resHeaders, body));
            });
          },
          open: nothing,
          write: nothing,
        };
        net.send(c, "up", requestBytes(target, headers), { note: "ask", wire }, () => server.handle(c, incoming(target, headers), out));
      });
    });
  }

  class FakeEventSource {
    static readonly CONNECTING = 0;
    static readonly OPEN = 1;
    static readonly CLOSED = 2;
    readyState = 0;
    onopen: Handler = null;
    onmessage: Handler = null;
    onerror: Handler = null;
    private listeners = new Map<string, readonly (() => void)[]>();
    private lastEventId = "";
    private retry = 3_000;
    private conn: Conn | null = null;
    private wire: WireHandle | null = null;
    private timer = 0;
    private readonly url: string;

    constructor(url: string) {
      this.url = url;
      this.connect();
    }

    addEventListener(type: string, listener: () => void): void {
      this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
    }

    close(): void {
      if (this.readyState === 2) return;
      this.readyState = 2;
      clock.clearTimeout(this.timer);
      const conn = this.conn;
      this.conn = null;
      this.wire?.end("lost");
      if (conn) net.close(conn);
    }

    private connect(): void {
      const wire = log.begin("stream");
      this.wire = wire;
      const headers: Headers = this.lastEventId ? { "Last-Event-ID": this.lastEventId } : {};
      connect((c) => {
        if (this.readyState === 2 || this.wire !== wire) {
          net.close(c);
          return;
        }
        this.conn = c;
        wire.use(c.id);
        c.onCut = () => this.dropped(c, wire);
        const out: Outgoing = {
          respond: (status) => net.send(c, "down", EMPTY_RESPONSE_BYTES, { note: status < 400 ? "empty" : "refused", wire, status }, () => this.failed(c, status)),
          open: (resHeaders) =>
            net.send(c, "down", RESPONSE_HEADER_BYTES + headerBytes(resHeaders), { note: "open", wire, status: 200 }, () => {
              if (this.conn !== c) return;
              this.readyState = 1;
              this.onopen?.({ type: "open" });
            }),
          write: (text) =>
            net.send(c, "down", text.length + CHUNK_BYTES, { ...eventLabel(text), wire }, () => {
              if (this.conn === c) this.parse(text);
            }, true),
        };
        net.send(c, "up", requestBytes(this.url, headers), { note: "ask", wire }, () => server.handle(c, incoming(this.url, headers), out));
      });
    }

    private dropped(c: Conn, wire: WireHandle): void {
      if (this.conn !== c) return;
      wire.end("cut");
      this.conn = null;
      this.readyState = 0;
      this.onerror?.({ type: "error" });
      if (this.readyState === 0) this.timer = clock.setTimeout(() => this.connect(), this.retry);
    }

    private failed(c: Conn, status: number): void {
      if (this.conn !== c) return;
      this.wire?.end(status < 400 ? "closed" : "refused");
      this.conn = null;
      net.close(c);
      this.readyState = 2;
      this.onerror?.({ type: "error" });
    }

    private parse(text: string): void {
      for (const block of text.split("\n\n")) {
        if (block === "") continue;
        let type = "message";
        let data = "";
        for (const line of block.split("\n")) {
          const at = line.indexOf(": ");
          const field = at === -1 ? line.replace(/:$/, "") : line.slice(0, at);
          const value = at === -1 ? "" : line.slice(at + 2);
          if (field === "id") this.lastEventId = value;
          else if (field === "event") type = value;
          else if (field === "data") data = value;
          else if (field === "retry") this.retry = Number(value);
        }
        if (!block.includes("data")) continue;
        if (type === "message") this.onmessage?.({ type, data, lastEventId: this.lastEventId });
        else for (const listener of this.listeners.get(type) ?? []) listener();
      }
    }
  }

  class FakeWebSocket {
    static readonly CONNECTING = 0;
    static readonly OPEN = 1;
    static readonly CLOSING = 2;
    static readonly CLOSED = 3;
    readyState = 0;
    onopen: Handler = null;
    onmessage: Handler = null;
    onclose: Handler = null;
    onerror: Handler = null;
    private conn: Conn | null = null;
    private receive: ((text: string) => void) | null = null;
    private readonly wire: WireHandle;

    constructor(url: string) {
      this.wire = log.begin("stream");
      void net.dial().then((c) => {
        if (this.readyState === 3) {
          net.close(c);
          return;
        }
        this.conn = c;
        this.wire.use(c.id);
        c.onCut = () => this.ended(c);
        net.send(c, "up", UPGRADE_REQUEST_BYTES + url.length, { note: "ask", wire: this.wire }, () => {
          if (net.path === "buffer") {
            net.send(c, "down", EMPTY_RESPONSE_BYTES, { note: "refused", wire: this.wire }, () => this.refused(c));
            return;
          }
          this.receive = server.socket(c, (text) =>
            net.send(c, "down", text.length + (text.length < 126 ? 2 : 4), { ...frameLabel(text), wire: this.wire }, () => {
              if (this.conn === c && this.readyState === 1) this.onmessage?.({ type: "message", data: text });
            }),
          );
          net.send(c, "down", UPGRADE_RESPONSE_BYTES, { note: "open", wire: this.wire, status: 101 }, () => {
            if (this.conn !== c || this.readyState !== 0) return;
            this.readyState = 1;
            this.onopen?.({ type: "open" });
          });
        });
      });
    }

    send(data: string): void {
      const c = this.conn;
      if (!c || this.readyState !== 1) return;
      net.send(c, "up", data.length + WS_CLIENT_FRAME_BYTES, { note: data === "ping" ? "ping" : "after", wire: this.wire }, () => this.receive?.(data));
    }

    close(): void {
      if (this.readyState === 3) return;
      this.readyState = 3;
      const c = this.conn;
      this.conn = null;
      this.wire.end("lost");
      if (c) {
        net.send(c, "up", WS_CLOSE_BYTES, { note: "close", wire: this.wire }, nothing);
        net.close(c);
      }
      clock.setTimeout(() => this.onclose?.({ type: "close", code: 1000 }), RTT_MS);
    }

    private ended(c: Conn): void {
      if (this.conn !== c) return;
      this.wire.end("cut");
      this.conn = null;
      this.readyState = 3;
      this.onclose?.({ type: "close", code: 1006 });
    }

    private refused(c: Conn): void {
      if (this.conn !== c) return;
      this.wire.end("refused");
      this.conn = null;
      net.close(c);
      this.readyState = 3;
      this.onerror?.({ type: "error" });
      this.onclose?.({ type: "close", code: 1006 });
    }
  }

  let visibility: readonly (() => void)[] = [];
  const hidden = plan.hidden;
  const document = {
    get hidden() {
      const now = clock.now();
      return hidden !== null && now >= hidden.start && now < hidden.end;
    },
    addEventListener(type: string, listener: () => void) {
      if (type === "visibilitychange") visibility = [...visibility, listener];
    },
  };
  if (hidden) {
    for (const at of [hidden.start, hidden.end]) {
      clock.setTimeout(() => {
        for (const listener of visibility) listener();
      }, at);
    }
  }

  return {
    fetch: fakeFetch,
    EventSource: FakeEventSource as unknown as typeof EventSource,
    WebSocket: FakeWebSocket as unknown as typeof WebSocket,
    document: document as unknown as Web["document"],
    setTimeout: (handler, ms) => clock.setTimeout(handler, ms),
    clearTimeout: (id) => clock.clearTimeout(id),
  };
}
