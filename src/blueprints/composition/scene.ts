import type { Tone } from "../kit/types";

export type Variant = "inherit" | "wrap" | "parts";
export type Method = "add" | "addAll" | "total";

export const METHODS: readonly Method[] = ["add", "addAll", "total"];

export interface Ran {
  calls: number;
  passed: number;
  value: string;
  tone?: Tone;
}

export interface Slot {
  readonly name: string;
  state: "asked" | "in" | "refused" | "skipped";
}

export interface Ref {
  readonly id: number;
  readonly chain: readonly string[];
  as: string;
  seats: number;
  total: string;
  note: string;
  old: boolean;
  tone?: Tone;
}

export function builds(variant: Variant, member: boolean): readonly string[] {
  if (variant === "inherit") return [member ? "new OnlineMemberOrder()" : "new OnlineOrder()"];
  if (variant === "wrap") return member ? ["new MemberPrice(10,", "  new SeatLimit(6,", "    new Order()))"] : ["new SeatLimit(6,", "  new Order())"];
  return ["new Order(", "  [new SeatLimit(6)],", member ? "  new MemberPrice(10))" : "  new StandardPrice())"];
}

const JOINS: Readonly<Record<Variant, readonly string[]>> = {
  inherit: ["const next = new OnlineMemberOrder();", "next.addAll(order.seats);"],
  wrap: ["order = new MemberPrice(10, order);"],
  parts: ["order.use(new MemberPrice(10));"],
};

export class Scene {
  readonly variant: Variant;
  readonly built = new Set<string>();
  readonly ran = new Map<string, Ran>();
  slots: Slot[] = [];
  refs: Ref[] = [];
  oneStep = false;
  code: readonly string[];
  codeRan = false;
  rule: string | null = null;
  pricing: string | null = null;
  check: { readonly held: number; readonly adding: number; readonly ok: boolean } | null = null;
  priced: { readonly piece: string; readonly sub: string; readonly total: string } | null = null;

  constructor(variant: Variant) {
    this.variant = variant;
    this.code = builds(variant, true);
  }

  of(piece: string, method: Method): Ran {
    const key = `${piece}.${method}`;
    const found = this.ran.get(key) ?? { calls: 0, passed: 0, value: "" };
    this.ran.set(key, found);
    return found;
  }

  ask(seats: readonly string[]): void {
    this.slots = [...this.slots.filter((s) => s.state === "in"), ...seats.map((name) => ({ name, state: "asked" as const }))];
  }

  store(seats: readonly string[]): void {
    for (const slot of this.slots) if (seats.includes(slot.name)) slot.state = "in";
  }

  refuse(seats: readonly string[]): void {
    for (const slot of this.slots) if (slot.state === "asked") slot.state = seats.includes(slot.name) ? "refused" : "skipped";
  }

  runs(code: readonly string[]): void {
    this.code = code;
    this.codeRan = true;
  }

  joins(): void {
    this.runs(JOINS[this.variant]);
  }

  get current(): Ref | undefined {
    return this.refs.findLast((r) => !r.old);
  }
}
