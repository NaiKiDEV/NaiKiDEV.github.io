import { pressWith } from "../../../pattern-kit/pointer";
import { demoSnapshot, isIdle } from "./demo";

export const PLAYS = ["first-load", "switch-home", "switch-back", "reload", "reload-offline", "later", "four-homes"] as const;

export type PlayName = (typeof PLAYS)[number];

export interface PlayContext {
  readonly root: HTMLElement;
  readonly signal: AbortSignal;
  readonly reduced: boolean;
}

const POLL_MS = 80;
const SETTLE_LIMIT_MS = 8000;
const PERSIST_MS = 1250;
const LOOK_MS = 900;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function find(ctx: PlayContext, selector: string): HTMLElement | null {
  return ctx.root.querySelector<HTMLElement>(selector);
}

async function press(ctx: PlayContext, selector: string): Promise<void> {
  if (ctx.signal.aborted) return;
  const el = find(ctx, selector);
  if (el) await pressWith(ctx.root, el, ctx.signal, ctx.reduced);
}

async function settle(ctx: PlayContext, persisted = true): Promise<void> {
  const start = performance.now();
  let quiet = 0;
  while (quiet < 3 && performance.now() - start < SETTLE_LIMIT_MS && !ctx.signal.aborted) {
    await wait(POLL_MS);
    quiet = isIdle() ? quiet + 1 : 0;
  }
  if (persisted && !ctx.signal.aborted) await wait(PERSIST_MS);
}

function currentHome(ctx: PlayContext): string {
  return find(ctx, '.homes [aria-pressed="true"]')?.dataset.home ?? "";
}

async function home(ctx: PlayContext, id: string): Promise<void> {
  if (currentHome(ctx) === id) return;
  await press(ctx, `.homes [data-home="${id}"]`);
  await settle(ctx);
}

async function goOffline(ctx: PlayContext): Promise<void> {
  if (demoSnapshot().online) await press(ctx, '[data-control="online"]');
}

async function goOnline(ctx: PlayContext): Promise<void> {
  if (!demoSnapshot().online) await press(ctx, '[data-control="online"]');
}

async function reopen(ctx: PlayContext, control: string): Promise<void> {
  await press(ctx, `[data-control="${control}"]`);
  await wait(POLL_MS);
  await settle(ctx, false);
}

async function later(ctx: PlayContext): Promise<void> {
  await goOffline(ctx);
  await reopen(ctx, "later");
  if (ctx.signal.aborted) return;
  await wait(LOOK_MS * 2);
  await goOnline(ctx);
  await wait(POLL_MS);
  await settle(ctx);
}

async function switchBack(ctx: PlayContext): Promise<void> {
  await home(ctx, "kaunas");
  await wait(LOOK_MS);
  await home(ctx, "vilnius");
}

async function fourHomes(ctx: PlayContext): Promise<void> {
  await reopen(ctx, "reload");
  await wait(LOOK_MS / 2);
  for (const id of ["kaunas", "klaipeda", "riga"]) {
    await wait(LOOK_MS / 2);
    await home(ctx, id);
  }
}

export function isPlay(name: string): name is PlayName {
  return (PLAYS as readonly string[]).includes(name);
}

export async function runPlay(name: PlayName, ctx: PlayContext): Promise<void> {
  await settle(ctx);
  if (ctx.signal.aborted) return;
  if (name === "first-load") return reopen(ctx, "clear");
  if (name === "switch-home") return home(ctx, currentHome(ctx) === "kaunas" ? "klaipeda" : "kaunas");
  if (name === "switch-back") return switchBack(ctx);
  if (name === "reload") return reopen(ctx, "reload");
  if (name === "reload-offline") return goOffline(ctx).then(() => reopen(ctx, "reload"));
  if (name === "later") return later(ctx);
  return fourHomes(ctx);
}
