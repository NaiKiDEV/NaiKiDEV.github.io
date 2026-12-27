import type { VirtualClock } from "../../../figures/kit/tape/clock.ts";
import type { Random } from "../../../figures/kit/tape/random.ts";
import {
  HANDSHAKE_BYTES,
  HANDSHAKE_RTTS,
  IDLE_CUT_MS,
  JITTER_MS,
  KEEPALIVE_MS,
  PROXY_FLUSH_BYTES,
  RTT_MS,
  SYN_RETRY_MS,
} from "./constants.ts";
import type { Dir, Label, Log } from "./log.ts";
import type { Path, Span } from "./plan.ts";

export interface Conn {
  readonly id: number;
  open: boolean;
  dead: boolean;
  pooled: boolean;
  arrival: Record<Dir, number>;
  idle: number;
  held: { bytes: number; queue: readonly (() => void)[] };
  onCut: (() => void) | null;
  onClientGone: (() => void) | null;
}

export interface Net {
  dial(): Promise<Conn>;
  send(conn: Conn, dir: Dir, bytes: number, label: Label, deliver: () => void, streamed?: boolean): void;
  close(conn: Conn): void;
  take(): Conn | null;
  give(conn: Conn): void;
  readonly path: Path;
}

export interface NetOptions {
  readonly clock: VirtualClock;
  readonly log: Log;
  readonly random: Random;
  readonly path: Path;
  readonly outages: readonly Span[];
}

export function createNet({ clock, log, random, path, outages }: NetOptions): Net {
  let nextId = 1;
  let live: readonly Conn[] = [];
  let pool: readonly Conn[] = [];

  const overlaps = (from: number, to: number) => outages.some((o) => o.start < to && o.end > from);
  const oneWay = () => RTT_MS / 2 + random() * JITTER_MS;

  for (const outage of outages) {
    clock.setTimeout(() => {
      for (const conn of live) {
        if (!conn.open) continue;
        conn.dead = true;
        log.died(conn.id);
      }
    }, outage.start);
  }

  function later(ms: number, fn: () => void): void {
    clock.setTimeout(fn, ms);
  }

  function cut(conn: Conn): void {
    if (!conn.open) return;
    conn.open = false;
    log.closed(conn.id);
    live = live.filter((other) => other !== conn);
    if (conn.dead) return;
    later(oneWay(), () => conn.onCut?.());
    later(oneWay(), () => conn.onClientGone?.());
  }

  function touch(conn: Conn): void {
    if (path !== "idle") return;
    clock.clearTimeout(conn.idle);
    conn.idle = clock.setTimeout(() => cut(conn), IDLE_CUT_MS);
  }

  function flush(conn: Conn): void {
    const queue = conn.held.queue;
    conn.held = { bytes: 0, queue: [] };
    for (const deliver of queue) deliver();
  }

  function dial(): Promise<Conn> {
    const conn: Conn = {
      id: nextId,
      open: false,
      dead: false,
      pooled: false,
      arrival: { up: 0, down: 0 },
      idle: 0,
      held: { bytes: 0, queue: [] },
      onCut: null,
      onClientGone: null,
    };
    nextId += 1;
    const now = clock.now();
    const handshake = HANDSHAKE_RTTS * RTT_MS + random() * JITTER_MS;
    const retry = SYN_RETRY_MS.find((offset) => !overlaps(now + offset, now + offset + handshake));
    return new Promise((resolve) => {
      if (retry === undefined) return;
      later(retry + handshake, () => {
        conn.open = true;
        live = [...live, conn];
        log.opened(conn.id);
        log.bytes(HANDSHAKE_BYTES);
        touch(conn);
        resolve(conn);
      });
    });
  }

  function send(conn: Conn, dir: Dir, bytes: number, label: Label, deliver: () => void, streamed = false): void {
    log.bytes(bytes);
    const hop = log.hop(conn.id, dir, label);
    const arrive = () => {
      hop.got();
      deliver();
    };
    if (!conn.open || conn.dead) return;
    touch(conn);
    const at = Math.max(clock.now() + oneWay(), conn.arrival[dir]);
    conn.arrival[dir] = at;
    later(at - clock.now(), () => {
      if (!conn.open || conn.dead) return;
      if (dir === "down" && streamed && path === "buffer") {
        hop.hold();
        conn.held = { bytes: conn.held.bytes + bytes, queue: [...conn.held.queue, arrive] };
        if (conn.held.bytes >= PROXY_FLUSH_BYTES) flush(conn);
        return;
      }
      arrive();
    });
  }

  function close(conn: Conn): void {
    if (!conn.open) return;
    conn.open = false;
    log.closed(conn.id);
    conn.pooled = false;
    pool = pool.filter((other) => other !== conn);
    live = live.filter((other) => other !== conn);
    clock.clearTimeout(conn.idle);
    if (conn.dead) return;
    later(oneWay(), () => conn.onClientGone?.());
  }

  function take(): Conn | null {
    const conn = pool.at(-1) ?? null;
    if (!conn) return null;
    pool = pool.slice(0, -1);
    conn.pooled = false;
    return conn;
  }

  function give(conn: Conn): void {
    if (!conn.open) return;
    conn.pooled = true;
    conn.onCut = () => {
      pool = pool.filter((other) => other !== conn);
    };
    conn.onClientGone = null;
    pool = [...pool, conn];
    const since = clock.now();
    later(KEEPALIVE_MS, () => {
      if (!conn.pooled || !conn.open || clock.now() - since < KEEPALIVE_MS) return;
      if (conn.arrival.down > since || conn.arrival.up > since) return;
      cut(conn);
    });
  }

  return { dial, send, close, take, give, path };
}
