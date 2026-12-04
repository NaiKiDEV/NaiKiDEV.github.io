import { pressWith } from "../../../pattern-kit/pointer";
import { isServerIdle } from "./server";
import { getSession, isSessionIdle } from "./session";

export const PLAYS = ["add", "add-three", "sold-out"] as const;

export type PlayName = (typeof PLAYS)[number];

export interface PlayContext {
  readonly root: HTMLElement;
  readonly signal: AbortSignal;
  readonly reduced: boolean;
}

const POLL_MS = 60;
const READY_LIMIT_MS = 4000;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function ready(ctx: PlayContext): Promise<void> {
  const start = performance.now();
  while (!ctx.signal.aborted && performance.now() - start < READY_LIMIT_MS) {
    if (getSession()?.phase === "ready" && isServerIdle() && isSessionIdle()) return;
    await wait(POLL_MS);
  }
}

async function add(ctx: PlayContext, product: string, times: number): Promise<void> {
  await ready(ctx);
  for (let i = 0; i < times && !ctx.signal.aborted; i += 1) {
    const button = ctx.root.querySelector<HTMLButtonElement>(`[data-product="${product}"] button`);
    if (!button || button.disabled) return;
    await pressWith(ctx.root, button, ctx.signal, ctx.reduced);
  }
}

export function isPlay(name: string): name is PlayName {
  return (PLAYS as readonly string[]).includes(name);
}

export async function runPlay(name: PlayName, ctx: PlayContext): Promise<void> {
  if (name === "add") return add(ctx, "notebook", 1);
  if (name === "add-three") return add(ctx, "notebook", 3);
  return add(ctx, "mug", 3);
}
