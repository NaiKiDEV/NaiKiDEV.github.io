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

export class VersionConflict extends Error {
  constructor(
    readonly expected: number,
    readonly actual: number,
  ) {
    super(`expected v${expected}, found v${actual}`);
  }
}

const childKey = (order: number, n: number): string => `${order}:${n}`;

export class Database {
  readonly orders = new Map<number, OrderRow>();
  readonly tickets = new Map<string, TicketRow>();
  readonly fees = new Map<string, FeeRow>();
  readonly documents = new Map<number, DocumentRow>();
  private readonly locks = new Map<number, Promise<void>>();

  begin(): Transaction {
    return new Transaction(this);
  }

  ticketsOf(order: number): TicketRow[] {
    return [...this.tickets.values()].filter((r) => r.order_id === order).sort((a, b) => a.number - b.number);
  }

  feesOf(order: number): FeeRow[] {
    return [...this.fees.values()].filter((r) => r.order_id === order).sort((a, b) => a.position - b.position);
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
  private readonly log: (() => void)[] = [];
  private release: (() => void) | null = null;

  constructor(private readonly db: Database) {}

  async insertOrder(row: OrderRow): Promise<number> {
    this.release ??= await this.db.lock(row.id);
    if (this.db.orders.has(row.id)) return 0;
    this.log.push(() => this.db.orders.set(row.id, row));
    return 1;
  }

  async updateOrder(row: OrderRow, expected: number): Promise<number> {
    this.release ??= await this.db.lock(row.id);
    const current = this.db.orders.get(row.id);
    if (!current || current.version !== expected) return 0;
    this.log.push(() => this.db.orders.set(row.id, { ...row, version: expected + 1 }));
    return 1;
  }

  version(order: number): number {
    return this.db.orders.get(order)?.version ?? this.db.documents.get(order)?.version ?? 0;
  }

  insertTicket(row: TicketRow): number {
    this.log.push(() => this.db.tickets.set(childKey(row.order_id, row.number), row));
    return 1;
  }

  updateTicket(row: TicketRow): number {
    const key = childKey(row.order_id, row.number);
    if (!this.db.tickets.has(key)) return 0;
    this.log.push(() => this.db.tickets.set(key, row));
    return 1;
  }

  deleteTicket(order: number, n: number): number {
    const key = childKey(order, n);
    if (!this.db.tickets.has(key)) return 0;
    this.log.push(() => this.db.tickets.delete(key));
    return 1;
  }

  insertFee(row: FeeRow): number {
    this.log.push(() => this.db.fees.set(childKey(row.order_id, row.position), row));
    return 1;
  }

  updateFee(row: FeeRow): number {
    const key = childKey(row.order_id, row.position);
    if (!this.db.fees.has(key)) return 0;
    this.log.push(() => this.db.fees.set(key, row));
    return 1;
  }

  deleteFee(order: number, position: number): number {
    const key = childKey(order, position);
    if (!this.db.fees.has(key)) return 0;
    this.log.push(() => this.db.fees.delete(key));
    return 1;
  }

  deleteFeesOf(order: number): number {
    const keys = this.db.feesOf(order).map((r) => childKey(order, r.position));
    this.log.push(() => keys.forEach((k) => this.db.fees.delete(k)));
    return keys.length;
  }

  async insertDocument(row: DocumentRow): Promise<number> {
    this.release ??= await this.db.lock(row.id);
    if (this.db.documents.has(row.id)) return 0;
    this.log.push(() => this.db.documents.set(row.id, row));
    return 1;
  }

  async updateDocument(row: DocumentRow, expected: number): Promise<number> {
    this.release ??= await this.db.lock(row.id);
    const current = this.db.documents.get(row.id);
    if (!current || current.version !== expected) return 0;
    this.log.push(() => this.db.documents.set(row.id, { ...row, version: expected + 1 }));
    return 1;
  }

  commit(): void {
    for (const apply of this.log) apply();
    this.end();
  }

  rollback(): void {
    this.end();
  }

  private end(): void {
    this.log.length = 0;
    this.release?.();
    this.release = null;
  }
}
