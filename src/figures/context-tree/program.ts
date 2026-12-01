import type { Bug } from "./broken.ts";
import type { Tape } from "../kit/tape/index.ts";

export const FIGURE = "context-tree";
export const ROOT = "background";
export const FLAGS = ["late-listener", "timer-overflow", "leak", "past-deadline", "wall-clock"] as const satisfies readonly (Bug | "leak")[];

export type Flag = (typeof FLAGS)[number];

export interface NodeSpec {
  readonly id: string;
  readonly parent: string;
  readonly at: number;
  readonly timeout?: number;
  readonly done?: number;
}

export interface Program {
  readonly nodes: readonly NodeSpec[];
  readonly cancels?: readonly (readonly [number, string])[];
  readonly jump?: { readonly at: number; readonly ms: number };
}

export interface Action {
  readonly kind: "cancel";
  readonly node: string;
}

const DAY = 24 * 60 * 60 * 1000;

export const MAIN: Program = {
  nodes: [
    { id: "request", parent: ROOT, at: 100 },
    { id: "auth", parent: "request", at: 300, timeout: 1000, done: 900 },
    { id: "search", parent: "request", at: 1000, timeout: 2000 },
    { id: "db", parent: "search", at: 1200, timeout: 4000 },
    { id: "cache", parent: "search", at: 1200, timeout: 1000 },
    { id: "render", parent: "request", at: 1500 },
  ],
};

export const MAIN_TAPE: Tape<Action> = { seed: 1, inputs: [{ at: 4200, value: { kind: "cancel", node: "request" } }] };
export const DOCKED_TAPE: Tape<Action> = { seed: 1, inputs: [] };

export const TIMEOUTS = [null, 1000, 2000, 4000] as const;

export type Timeouts = Readonly<Record<string, number | null>>;

export function withTimeouts(program: Program, timeouts: Timeouts): Program {
  return {
    ...program,
    nodes: program.nodes.map((node) => (node.id in timeouts ? { ...node, timeout: timeouts[node.id] ?? undefined } : node)),
  };
}

const task = (n: number): NodeSpec => ({ id: `task${n}`, parent: ROOT, at: 200 + (n - 1) * 800, done: 800 + (n - 1) * 800 });

export const DOCKED: Readonly<Record<Flag, Program>> = {
  "late-listener": {
    nodes: [
      { id: "request", parent: ROOT, at: 100 },
      { id: "retry", parent: "request", at: 1400, timeout: 1500 },
      { id: "log", parent: "request", at: 1400 },
    ],
    cancels: [[900, "request"]],
  },
  "timer-overflow": {
    nodes: [
      { id: "job", parent: ROOT, at: 300, timeout: 30 * DAY },
      { id: "poll", parent: ROOT, at: 300, timeout: 2500 },
    ],
  },
  leak: { nodes: [task(1), task(2), task(3), task(4)] },
  "past-deadline": {
    nodes: [
      { id: "request", parent: ROOT, at: 100 },
      { id: "call", parent: "request", at: 1400, timeout: -300 },
    ],
    cancels: [[900, "request"]],
  },
  "wall-clock": {
    nodes: [
      { id: "request", parent: ROOT, at: 100, timeout: 3000 },
      { id: "db", parent: "request", at: 400 },
    ],
    jump: { at: 1200, ms: -2000 },
  },
};
