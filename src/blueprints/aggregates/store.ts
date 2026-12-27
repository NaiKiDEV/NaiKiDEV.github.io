import { UniqueViolation, VersionConflict } from "./domain";

interface Versioned<T> {
  readonly version: number;
  readonly data: T;
}

export class VersionedTable<T> {
  private readonly rows = new Map<string, Versioned<T>>();

  seed(key: string, data: T, version: number): void {
    this.rows.set(key, { version, data });
  }

  peek(key: string): Versioned<T> | null {
    return this.rows.get(key) ?? null;
  }

  load(key: string): Versioned<T> | null {
    const row = this.rows.get(key);
    return row ? { version: row.version, data: structuredClone(row.data) } : null;
  }

  version(key: string): number {
    return this.rows.get(key)?.version ?? 0;
  }

  save(key: string, data: T, expected: number): number {
    const actual = this.version(key);
    if (actual !== expected) throw new VersionConflict(expected, actual);
    const version = actual + 1;
    this.rows.set(key, { version, data: structuredClone(data) });
    return version;
  }

  values(): T[] {
    return [...this.rows.values()].map((r) => r.data);
  }
}

export interface LockEntry {
  readonly key: string;
  readonly owner: number;
  state: "waits" | "holds" | "released";
}

export class RowLocks {
  readonly log: LockEntry[] = [];
  private readonly held = new Map<string, { owner: number; done: Promise<void> }>();
  private readonly releasers = new Map<string, () => void>();

  holder(key: string): number | null {
    return this.held.get(key)?.owner ?? null;
  }

  async acquire(key: string, owner: number): Promise<void> {
    if (this.holder(key) === owner) return;
    const entry: LockEntry = { key, owner, state: "waits" };
    this.log.push(entry);
    for (;;) {
      const current = this.held.get(key);
      if (!current) break;
      await current.done;
    }
    let release!: () => void;
    const done = new Promise<void>((r) => (release = r));
    this.held.set(key, { owner, done });
    this.releasers.set(`${owner}:${key}`, release);
    entry.state = "holds";
  }

  releaseAll(owner: number): void {
    for (const [key, lock] of [...this.held]) {
      if (lock.owner !== owner) continue;
      this.held.delete(key);
      this.releasers.get(`${owner}:${key}`)?.();
      this.releasers.delete(`${owner}:${key}`);
    }
    for (const entry of this.log) if (entry.owner === owner && entry.state === "holds") entry.state = "released";
  }
}

export class UniqueIndex {
  private readonly keys = new Map<string, number>();
  readonly name: string;

  constructor(name: string) {
    this.name = name;
  }

  insertAll(entries: readonly string[], owner: number): void {
    for (const key of entries) {
      if (this.keys.has(key)) throw new UniqueViolation(this.name, key);
    }
    for (const key of entries) this.keys.set(key, owner);
  }

  deleteOwner(owner: number): number {
    let n = 0;
    for (const [key, o] of [...this.keys]) {
      if (o === owner) {
        this.keys.delete(key);
        n += 1;
      }
    }
    return n;
  }

  owner(key: string): number | null {
    return this.keys.get(key) ?? null;
  }
}
