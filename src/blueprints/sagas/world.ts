import { DB_MS, Entry, Payments, Provider, Sales, type ProviderMode } from "./model";
import type { CommandType, Message, MessageType, Outcome, ProcessRow } from "./process";

export type Context = "sales" | "payments" | "entry";
export type TxState = "open" | "committed" | "rolled back";
export type Vote = "open" | "prepared" | "committed" | "rolled back";
export type StepState = "later" | "sent" | "done" | "failed" | "undone";
export type Trigger = Exclude<MessageType, "payment refunded"> | "order expired";
export type Scenario = "order" | "declined" | "timeout" | "twice";

export interface LocalTx {
  readonly key: string;
  readonly at: number;
  text: string;
  state: TxState;
  readonly failed?: boolean;
  readonly undoes?: string;
}

const MODES: Readonly<Record<Scenario, ProviderMode>> = { order: "approve", declined: "decline", timeout: "lose-answer", twice: "approve" };

class World {
  readonly sales = new Sales();
  readonly payments = new Payments();
  readonly entry = new Entry();
  readonly provider: Provider;
  readonly ledger: Readonly<Record<Context, LocalTx[]>> = { sales: [], payments: [], entry: [] };
  now = 0;
  lockMs = 0;

  constructor(scenario: Scenario) {
    this.provider = new Provider(MODES[scenario]);
  }

  commit(context: Context, key: string, text: string, change: () => boolean, extra: Pick<LocalTx, "failed" | "undoes"> = {}): boolean {
    if (!change()) return false;
    this.ledger[context].push({ key, at: this.now, text, state: "committed", ...extra });
    if (context === "sales") this.lockMs = Math.max(this.lockMs, DB_MS);
    return true;
  }
}

export class OneWorld extends World {
  readonly votes = new Map<Context, Vote>();
  readonly steps: Record<"hold" | "charge" | "issue" | "commit", StepState> = { hold: "later", charge: "later", issue: "later", commit: "later" };
  readonly requests = new Map<string, number>();
  readonly staged: { context: Context; change: () => boolean }[] = [];
  locked = false;

  stage(context: Context, key: string, text: string, change: () => boolean): void {
    this.votes.set(context, "open");
    this.staged.push({ context, change });
    const row = this.ledger[context].find((r) => r.key === key);
    if (row) row.text = text;
    else this.ledger[context].push({ key, at: this.now, text, state: "open" });
    this.spend(DB_MS);
  }

  spend(ms: number): void {
    if (this.votes.size > 0) this.lockMs += ms;
  }

  vote(vote: Vote): void {
    for (const context of this.votes.keys()) this.votes.set(context, vote);
    this.spend(DB_MS);
  }

  end(state: "committed" | "rolled back"): void {
    if (state === "committed") for (const s of this.staged) s.change();
    for (const rows of Object.values(this.ledger)) for (const row of rows) row.state = state;
    this.vote(state);
    this.locked = false;
    this.staged.length = 0;
  }
}

export class ChoreoWorld extends World {
  readonly fired = new Set<string>();
}

export class ManagedWorld extends World {
  row: ProcessRow | undefined;
  last: { id: number; outcome: Outcome } | undefined;
  readonly sent = new Set<CommandType>();
  redeliver: MessageType | null;
  private ids = 0;

  constructor(scenario: Scenario) {
    super(scenario);
    this.redeliver = scenario === "twice" ? "payment captured" : null;
  }

  message(type: MessageType, order: number, seats?: readonly string[]): Message {
    this.ids += 1;
    return { id: this.ids, type, order, seats };
  }
}

export type SagaWorld = OneWorld | ChoreoWorld | ManagedWorld;
