import { createClock } from "../../../figures/kit/tape/clock.ts";
import { hashKey, seeded } from "../../../figures/kit/tape/random.ts";
import { longPoll } from "../client/long-poll.ts";
import { serverSent } from "../client/server-sent.ts";
import { shortPoll } from "../client/short-poll.ts";
import { socket } from "../client/socket.ts";
import type { Board, Card, Snapshot, Web } from "../client/web.ts";
import { createWeb } from "./browser.ts";
import { RUN_MS } from "./constants.ts";
import { createLog, type Log, type Trace } from "./log.ts";
import { createNet } from "./net.ts";
import { applyChange, planFor, type Conditions, type Plan } from "./plan.ts";
import { createServer } from "./server.ts";

export type OptionId = "short" | "long" | "sse" | "ws";

export const OPTION_IDS: readonly OptionId[] = ["short", "long", "sse", "ws"];

const CLIENTS: Record<OptionId, (web: Web, board: Board) => void> = {
  short: shortPoll,
  long: longPoll,
  sse: serverSent,
  ws: socket,
};

export interface Run {
  readonly key: string;
  readonly plan: Plan;
  readonly traces: Readonly<Record<OptionId, Trace>>;
}

function createBoard(initial: Snapshot, log: Log): Board {
  let version = initial.version;
  let cards: readonly Card[] = initial.cards;
  return {
    get version() {
      return version;
    },
    apply(changes) {
      for (const change of changes) {
        if (change.id <= version) continue;
        cards = applyChange(cards, change);
        version = change.id;
        log.deliver(change.id);
      }
    },
    replace(snapshot) {
      if (snapshot.version <= version) return;
      for (let id = version + 1; id <= snapshot.version; id += 1) log.deliver(id);
      version = snapshot.version;
      cards = snapshot.cards;
    },
  };
}

const SLICE_MS = 2_500;
const BUSY_MS = 12;

const breathe = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

async function runOption(id: OptionId, plan: Plan, conditions: Conditions, seed: number): Promise<Trace> {
  const clock = createClock();
  const log = createLog(clock.now, plan.changes.length);
  const net = createNet({
    clock,
    log,
    random: seeded(hashKey(seed, `net:${id}`)),
    path: conditions.path,
    outages: plan.outages,
  });
  const server = createServer(clock, plan);
  CLIENTS[id](createWeb({ clock, net, server, log, plan }), createBoard(plan.initial, log));
  let rested = performance.now();
  for (let until = SLICE_MS; until <= RUN_MS; until += SLICE_MS) {
    await clock.run(until);
    if (performance.now() - rested < BUSY_MS) continue;
    await breathe();
    rested = performance.now();
  }
  return log.finish();
}

export function runKey(conditions: Conditions, seed: number): string {
  return `${seed}:${conditions.rate}:${conditions.network}:${conditions.path}:${conditions.tab}`;
}

export async function runAll(conditions: Conditions, seed: number): Promise<Run> {
  const plan = planFor(seed, conditions);
  const traces: Partial<Record<OptionId, Trace>> = {};
  for (const id of OPTION_IDS) traces[id] = await runOption(id, plan, conditions, seed);
  return { key: runKey(conditions, seed), plan, traces: traces as Record<OptionId, Trace> };
}
