import type { Delivery, Field } from "../example/shared/delivery";
import { isServerIdle, setAreaUp } from "./server";
import { isScreenSettled } from "./tracing";
import { pressWith, typeWith } from "../../../pattern-kit/pointer";

export const PLAYS = ["submit-empty", "submit-outside", "fix-and-resend", "area-down", "submit-ok"] as const;

export type PlayName = (typeof PLAYS)[number];

export interface PlayContext {
  readonly root: HTMLElement;
  readonly signal: AbortSignal;
  readonly reduced: boolean;
}

const POLL_MS = 60;
const SETTLE_LIMIT_MS = 5000;
const BETWEEN_MS = 900;
const FIELD_GAP_MS = 120;

const OUTSIDE: Delivery = { name: "Ana", email: "ana@example.com", postcode: "12345" };
const INSIDE: Delivery = { ...OUTSIDE, postcode: "44280" };
const ORDER: readonly Field[] = ["name", "email", "postcode"];

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function input(ctx: PlayContext, field: Field): HTMLInputElement | null {
  return ctx.root.querySelector<HTMLInputElement>(`.fp-form input[name="${field}"]`);
}

async function press(ctx: PlayContext, el: HTMLElement | null): Promise<void> {
  if (el) await pressWith(ctx.root, el, ctx.signal, ctx.reduced);
}

async function type(ctx: PlayContext, field: Field, value: string): Promise<void> {
  const el = input(ctx, field);
  if (!el) return;
  await typeWith(ctx.root, el, value, ctx.signal, ctx.reduced);
  if (!ctx.reduced) await wait(FIELD_GAP_MS);
}

async function fill(ctx: PlayContext, delivery: Delivery): Promise<void> {
  for (const field of ORDER) await type(ctx, field, delivery[field]);
}

async function submit(ctx: PlayContext): Promise<void> {
  await press(ctx, ctx.root.querySelector<HTMLElement>(".fp-form button"));
  await settle(ctx);
}

async function settle(ctx: PlayContext): Promise<void> {
  const start = performance.now();
  let quiet = 0;
  while (quiet < 2 && performance.now() - start < SETTLE_LIMIT_MS && !ctx.signal.aborted) {
    await wait(POLL_MS);
    quiet = isServerIdle() && isScreenSettled() ? quiet + 1 : 0;
  }
}

async function fixAndResend(ctx: PlayContext): Promise<void> {
  await fill(ctx, OUTSIDE);
  await submit(ctx);
  if (ctx.signal.aborted) return;
  await wait(BETWEEN_MS);
  await type(ctx, "postcode", INSIDE.postcode);
  await submit(ctx);
}

async function areaDown(ctx: PlayContext): Promise<void> {
  await press(ctx, ctx.root.querySelector<HTMLElement>(".fp-switch"));
  if (ctx.signal.aborted) return;
  setAreaUp(false);
  await fill(ctx, INSIDE);
  await submit(ctx);
}

export function isPlay(name: string): name is PlayName {
  return (PLAYS as readonly string[]).includes(name);
}

export async function runPlay(name: PlayName, ctx: PlayContext): Promise<void> {
  if (name === "submit-empty") return submit(ctx);
  if (name === "submit-outside") return fill(ctx, OUTSIDE).then(() => submit(ctx));
  if (name === "fix-and-resend") return fixAndResend(ctx);
  if (name === "area-down") return areaDown(ctx);
  return fill(ctx, INSIDE).then(() => submit(ctx));
}
