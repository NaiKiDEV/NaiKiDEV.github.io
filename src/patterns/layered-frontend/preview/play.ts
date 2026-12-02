import { PRODUCTS, lowStock } from "./catalog";
import { isServerIdle } from "./server";
import { isStoreIdle } from "./tracing";

export const PLAYS = ["add", "add-until-empty"] as const;

export type PlayName = (typeof PLAYS)[number];

export interface PlayContext {
  readonly root: HTMLElement;
  readonly signal: AbortSignal;
  readonly reduced: boolean;
}

const PRESS_MS = 170;
const RELEASE_MS = 140;
const POLL_MS = 60;
const SETTLE_LIMIT_MS = 5000;
const BETWEEN_MS = 420;
const MAX_REPEATS = 6;
const OUT_OF_STOCK = "No more in stock";

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function find(ctx: PlayContext, selector: string): HTMLButtonElement | null {
  return ctx.root.querySelector<HTMLButtonElement>(selector);
}

function addButton(ctx: PlayContext, sku: string): HTMLButtonElement | null {
  return find(ctx, `[data-act="add"][data-sku="${sku}"] button`);
}

async function press(ctx: PlayContext, button: HTMLButtonElement): Promise<void> {
  if (ctx.signal.aborted || !button.isConnected) return;
  if (ctx.reduced) {
    button.click();
    return;
  }
  button.classList.add("is-pressed");
  await wait(PRESS_MS);
  if (!ctx.signal.aborted && button.isConnected) button.click();
  await wait(RELEASE_MS);
  button.classList.remove("is-pressed");
}

async function settle(ctx: PlayContext): Promise<void> {
  const start = performance.now();
  let quiet = 0;
  while (quiet < 2 && performance.now() - start < SETTLE_LIMIT_MS && !ctx.signal.aborted) {
    await wait(POLL_MS);
    quiet = isServerIdle() && isStoreIdle() ? quiet + 1 : 0;
  }
  await wait(BETWEEN_MS);
}

async function addFirst(ctx: PlayContext): Promise<void> {
  const button = addButton(ctx, PRODUCTS[0]?.id ?? "");
  if (button) await press(ctx, button);
}

async function addUntilEmpty(ctx: PlayContext): Promise<void> {
  const { id } = lowStock();
  for (let i = 0; i < MAX_REPEATS && !ctx.signal.aborted; i += 1) {
    const button = addButton(ctx, id);
    if (!button || button.textContent === OUT_OF_STOCK) return;
    await press(ctx, button);
    await settle(ctx);
  }
}

export function isPlay(name: string): name is PlayName {
  return (PLAYS as readonly string[]).includes(name);
}

export async function runPlay(name: PlayName, ctx: PlayContext): Promise<void> {
  if (name === "add") return addFirst(ctx);
  return addUntilEmpty(ctx);
}
