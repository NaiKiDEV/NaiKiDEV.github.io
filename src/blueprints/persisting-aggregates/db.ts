export interface OrderRow {
  readonly id: number;
  readonly performance_id: number;
  readonly status: string;
  readonly total_amount: string;
  readonly total_currency: string;
  readonly version: number;
}

export interface TicketRow {
  readonly order_id: number;
  readonly number: number;
  readonly seat: string;
  readonly price_amount: string;
  readonly price_currency: string;
}

export interface FeeRow {
  readonly order_id: number;
  readonly position: number;
  readonly name: string;
  readonly price_amount: string;
  readonly price_currency: string;
}

export interface DocumentRow {
  readonly id: number;
  readonly version: number;
  readonly document: string;
}

type Table = "orders" | "tickets" | "fees";
type Verb = "insert" | "update" | "delete";

type AnyRow = OrderRow | TicketRow | FeeRow | DocumentRow;

export interface Change {
  readonly table: Table;
  readonly verb: Verb;
  readonly n: number;
  readonly before: AnyRow | null;
  readonly after: AnyRow | null;
  open: boolean;
}

export class VersionConflict extends Error {
  readonly expected: number;
  readonly actual: number;

  constructor(expected: number, actual: number) {
    super(`expected version ${expected}, found ${actual}`);
    this.expected = expected;
    this.actual = actual;
  }
}

export class Database {
  readonly orders = new Map<number, OrderRow>();
  readonly tickets = new Map<number, TicketRow>();
  readonly fees = new Map<number, FeeRow>();
  readonly documents = new Map<number, DocumentRow>();
  changes: Change[] = [];
  missed: number | null = null;
  private readonly locks = new Map<number, Promise<void>>();

  begin(): Transaction {
    return new Transaction(this);
  }

  ticketRows(): TicketRow[] {
    return [...this.tickets.values()].sort((a, b) => a.number - b.number);
  }

  feeRows(): FeeRow[] {
    return [...this.fees.values()].sort((a, b) => a.position - b.position);
  }

  async lock(order: number): Promise<() => void> {
    for (;;) {
      const held = this.locks.get(order);
      if (!held) break;
      await held;
    }
    let release!: () => void;
    this.locks.set(order, new Promise<void>((r) => (release = r)));
    return () => {
      this.locks.delete(order);
      release();
    };
  }
}

export class Transaction {
  private readonly db: Database;
  private readonly log: { change: Change; apply: () => void }[] = [];
  private release: (() => void) | null = null;

  constructor(db: Database) {
    this.db = db;
  }

  async insertOrder(row: OrderRow): Promise<number> {
    this.release ??= await this.db.lock(row.id);
    if (this.db.orders.has(row.id)) return 0;
    this.add({ table: "orders", verb: "insert", n: row.id, before: null, after: row }, () => this.db.orders.set(row.id, row));
    return 1;
  }

  async updateOrder(row: OrderRow, expected: number): Promise<number> {
    this.release ??= await this.db.lock(row.id);
    const current = this.db.orders.get(row.id);
    if (current?.version !== expected) return this.miss(expected);
    const next = { ...row, version: expected + 1 };
    this.add({ table: "orders", verb: "update", n: row.id, before: current, after: next }, () => this.db.orders.set(row.id, next));
    return 1;
  }

  version(order: number): number {
    return this.db.orders.get(order)?.version ?? this.db.documents.get(order)?.version ?? 0;
  }

  insertTicket(row: TicketRow): void {
    this.add({ table: "tickets", verb: "insert", n: row.number, before: null, after: row }, () => this.db.tickets.set(row.number, row));
  }

  updateTicket(row: TicketRow): void {
    this.add({ table: "tickets", verb: "update", n: row.number, before: this.db.tickets.get(row.number) ?? null, after: row }, () => this.db.tickets.set(row.number, row));
  }

  deleteTicket(n: number): void {
    this.add({ table: "tickets", verb: "delete", n, before: this.db.tickets.get(n) ?? null, after: null }, () => this.db.tickets.delete(n));
  }

  insertFee(row: FeeRow): void {
    this.add({ table: "fees", verb: "insert", n: row.position, before: null, after: row }, () => this.db.fees.set(row.position, row));
  }

  deleteFee(n: number): void {
    this.add({ table: "fees", verb: "delete", n, before: this.db.fees.get(n) ?? null, after: null }, () => this.db.fees.delete(n));
  }

  async insertDocument(row: DocumentRow): Promise<number> {
    this.release ??= await this.db.lock(row.id);
    if (this.db.documents.has(row.id)) return 0;
    this.add({ table: "orders", verb: "insert", n: row.id, before: null, after: row }, () => this.db.documents.set(row.id, row));
    return 1;
  }

  async updateDocument(row: DocumentRow, expected: number): Promise<number> {
    this.release ??= await this.db.lock(row.id);
    const current = this.db.documents.get(row.id);
    if (current?.version !== expected) return this.miss(expected);
    const next = { ...row, version: expected + 1 };
    this.add({ table: "orders", verb: "update", n: row.id, before: current, after: next }, () => this.db.documents.set(row.id, next));
    return 1;
  }

  commit(): void {
    for (const { change, apply } of this.log) {
      apply();
      change.open = false;
    }
    this.end();
  }

  rollback(): void {
    const mine = new Set(this.log.map((x) => x.change));
    this.db.changes = this.db.changes.filter((c) => !mine.has(c));
    this.end();
  }

  private miss(expected: number): number {
    this.db.missed = expected;
    return 0;
  }

  private add(change: Omit<Change, "open">, apply: () => void): void {
    if (this.log.length === 0) this.db.changes = [];
    const full = { ...change, open: true };
    this.db.changes.push(full);
    this.log.push({ change: full, apply });
  }

  private end(): void {
    this.log.length = 0;
    this.release?.();
    this.release = null;
  }
}
