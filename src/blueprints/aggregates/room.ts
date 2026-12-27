import type { Tone } from "../kit/types";
import { FIRST_ORDER, list } from "./domain";
import { SEATS } from "./seed";

export type Buyer = "buyer-a" | "buyer-b";
export type RuleId = "once" | "six" | "pay";

interface Check {
  readonly text: string;
  readonly state: "pass" | "fail" | "open";
}

export interface Attempt {
  readonly read: string;
  save: string;
  tone: "write" | "fail" | "muted";
}

interface OrderLine {
  readonly id: number;
  readonly seats: readonly string[];
  readonly total: string;
  readonly status: string;
}

interface Client {
  readonly text: string;
  readonly tone: Tone | "muted";
}

export type SeatCode = "-" | "." | "#" | "+" | "x" | "o" | "w";
export type Bound = "none" | "hall" | "seats";

export const plan = (code: (seat: string, index: number) => SeatCode): string => SEATS.map((s, i) => code(s, i)).join("");
export const EMPTY = plan(() => "-");

export class Work {
  readonly tag: string;
  readonly wants: readonly string[];
  title: string;
  order: OrderLine | null = null;
  dropped = false;
  hall = EMPTY;
  loaded = 0;
  bound: Bound = "none";
  refused = false;
  readonly attempts: Attempt[] = [];
  readonly checks = new Map<string, Check>();

  constructor(tag: string, title: string, wants: readonly string[]) {
    this.tag = tag;
    this.wants = wants;
    this.title = title;
  }

  get buyer(): boolean {
    return this.tag === "A" || this.tag === "B";
  }

  say(text: string): string {
    return this.buyer ? `${this.tag}: ${text}` : text;
  }

  check(piece: string, rule: RuleId, state: Check["state"], text: string): void {
    this.checks.set(`${piece}/${rule}`, { text, state });
  }

  load(hall: string, bound: Bound, read: string): void {
    this.hall = hall;
    this.bound = bound;
    this.loaded = [...hall].filter((c) => c !== "-").length;
    this.refused = false;
    this.attempts.push({ read, save: "", tone: "muted" });
  }

  mark(seats: readonly string[], code: SeatCode): void {
    const wanted = new Set(seats);
    const { hall } = this;
    this.hall = plan((s, i) => (wanted.has(s) ? code : (hall[i] as SeatCode)));
  }

  end(save: string, tone: Attempt["tone"]): void {
    const last = this.attempts[this.attempts.length - 1];
    if (last) {
      last.save = save;
      last.tone = tone;
    }
    this.refused = tone === "fail";
  }
}

export class Room {
  minute = 2;
  readonly works: Work[] = [];
  readonly touched = new Set<string>();
  readonly clients = new Map<Buyer, Client>();
  private nextOrder = FIRST_ORDER;

  newOrder(): number {
    const id = this.nextOrder;
    this.nextOrder += 1;
    return id;
  }

  begin(tag: string, title: string, seats: readonly string[]): Work {
    const work = new Work(tag, title, seats);
    this.works.push(work);
    for (const s of seats) this.touched.add(s);
    return work;
  }

  ask(who: Buyer, seats: readonly string[]): void {
    this.clients.set(who, { text: `wants ${list(seats)}`, tone: "muted" });
  }

  answer(who: Buyer, text: string, tone: Tone): void {
    this.clients.set(who, { text, tone });
  }
}
