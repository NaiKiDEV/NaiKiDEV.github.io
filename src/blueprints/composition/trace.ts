import type { Tone } from "../kit/types";
import type { Method, Scene } from "./scene";

export type Step =
  | { kind: "hop"; from: string; to: string; text: string; tone: Tone; carry: string }
  | { kind: "do"; change: (scene: Scene) => void }
  | { kind: "wait"; ms: number };

const CARRY = 22;

export class Trace {
  readonly steps: Step[] = [];
  private muted = false;

  hop(from: string, to: string, text: string, tone: Tone = "write", carry = text): void {
    if (!this.muted && from !== to) this.steps.push({ kind: "hop", from, to, text, tone, carry: carry.length > CARRY ? "" : carry });
  }

  do(change: (scene: Scene) => void): void {
    this.steps.push({ kind: "do", change });
  }

  wait(ms: number): void {
    if (!this.muted) this.steps.push({ kind: "wait", ms });
  }

  call(piece: string, method: Method): void {
    this.do((s) => void s.of(piece, method).calls++);
  }

  pass(piece: string, method: Method): void {
    this.do((s) => void s.of(piece, method).passed++);
  }

  value(piece: string, method: Method, value: string, tone?: Tone): void {
    this.do((s) => {
      const ran = s.of(piece, method);
      ran.value = value;
      ran.tone = tone;
    });
  }

  quietly<T>(fn: () => T): T {
    this.muted = true;
    try {
      return fn();
    } finally {
      this.muted = false;
    }
  }
}

export class Refused extends Error {
  readonly short: string;

  constructor(message: string, short = "refused") {
    super(message);
    this.short = short;
  }
}

export const money = (cents: number): string => (cents / 100).toFixed(2);

export const seatText = (seats: readonly string[]): string => (seats.length > 2 ? `${seats[0]} to ${seats[seats.length - 1]}` : seats.join(" and "));

export const discount = (cents: number, percent: number): number => cents - Math.round((cents * percent) / 100);

export interface Sellable {
  readonly id: number;
  readonly seats: readonly string[];
  add(seat: string): void;
  addAll(seats: readonly string[]): void;
  total(): number;
}

const PIECES = new Map<object, string>();

export function register(piece: string, type: { readonly prototype: object }): void {
  PIECES.set(type.prototype, piece);
}

export function pieceOf(obj: object): string {
  const piece = PIECES.get(Object.getPrototypeOf(obj) as object);
  if (!piece) throw new Error("Object has no piece");
  return piece;
}

export function chainOf(obj: object): string[] {
  const out: string[] = [];
  let proto = Object.getPrototypeOf(obj) as object | null;
  while (proto && PIECES.has(proto)) {
    out.push(PIECES.get(proto)!);
    proto = Object.getPrototypeOf(proto) as object | null;
  }
  return out;
}

function definer(obj: object, method: Method, from = 0): string {
  let proto = Object.getPrototypeOf(obj) as object | null;
  let at = 0;
  while (proto && PIECES.has(proto)) {
    if (at >= from && Object.hasOwn(proto, method)) return PIECES.get(proto)!;
    proto = Object.getPrototypeOf(proto) as object | null;
    at++;
  }
  throw new Error(`No class defines ${method}`);
}

interface Walk {
  readonly text: string;
  readonly tone?: Tone;
  readonly method?: Method;
}

export function walk(t: Trace, obj: object, from: string, to: string, w: Walk): void {
  const chain = chainOf(obj);
  const node = (i: number): string => (i < 0 ? "checkout" : chain[i]!);
  const index = (piece: string): number => {
    if (piece === "checkout") return -1;
    const at = chain.indexOf(piece);
    if (at < 0) throw new Error(`${piece} is not in the chain`);
    return at;
  };
  let i = index(from);
  const end = index(to);
  while (i !== end) {
    const next = i < end ? i + 1 : i - 1;
    const suffix = !w.method || i < 0 ? "" : next > i ? ", inherited" : ", overridden";
    t.hop(node(i), node(next), `${w.text}${suffix}`, w.tone ?? "write", w.text);
    if (w.method && next !== end) t.pass(node(next), w.method);
    i = next;
  }
}

export function dispatch(t: Trace, obj: object, at: string, method: Method, text: string, tone: Tone = "write"): string {
  const target = definer(obj, method);
  walk(t, obj, at, target, { text, tone, method });
  return target;
}

function superTarget(obj: object, at: string, method: Method): string {
  return definer(obj, method, chainOf(obj).indexOf(at) + 1);
}

export function superTotal(t: Trace, obj: object, at: string, call: () => number): number {
  const base = superTarget(obj, at, "total");
  walk(t, obj, at, base, { text: "super.total", tone: "read", method: "total" });
  const sub = call();
  walk(t, obj, base, at, { text: money(sub), tone: "read" });
  return sub;
}
