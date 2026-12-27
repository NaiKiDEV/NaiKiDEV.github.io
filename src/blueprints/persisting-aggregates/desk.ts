import type { CellTone } from "../kit/types";
import type { Order, OrderState } from "./domain";

export type Who = "client" | "psp";
export type Rules = "none" | "checked" | "skipped" | "refused";
export type Way = "save" | "load";

interface Told {
  readonly text: string;
  readonly tone: CellTone;
}

export interface Attempt {
  readonly who: Who;
  readonly read: number | null;
  result: string;
  tone: CellTone;
}

export class Session {
  readonly who: Who;
  loaded: OrderState | null = null;
  version: number | null = null;
  saved: number | null = null;
  order: Order | null = null;
  rules: Rules = "none";
  wired = false;
  compared = false;
  attempt: Attempt | null = null;

  constructor(who: Who) {
    this.who = who;
  }
}

export class Desk {
  readonly asks = new Map<Who, Told>();
  readonly holds = new Map<Who, Told>();
  readonly attempts: Attempt[] = [];
  shown: Session = new Session("client");
  shared = false;
  passes = 0;
  way: Way = "load";

  read(s: Session): void {
    s.attempt = { who: s.who, read: s.version, result: "", tone: "muted" };
    this.attempts.push(s.attempt);
  }

  pass(s: Session, way: Way): void {
    if (s !== this.shown) return;
    this.way = way;
    this.passes += 1;
  }

  end(s: Session, result: string, tone: CellTone): void {
    if (!s.attempt) this.read(s);
    s.attempt!.result = result;
    s.attempt!.tone = tone;
  }
}
