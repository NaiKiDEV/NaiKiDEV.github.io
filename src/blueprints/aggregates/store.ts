import { UniqueViolation, VersionConflict } from "./domain";


export class VersionedTable<T> {
  private readonly rows = new Map<string, { version: number; data: T }>();

  load(key: string): { version: number; data: T } | null {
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


export class RowLocks {
  private readonly held = new Map<string, { owner: number; done: Promise<void> }>();
  private readonly releasers = new Map<string, () => void>();

  holder(key: string): number | null {
    return this.held.get(key)?.owner ?? null;
  }

  async acquire(key: string, owner: number): Promise<void> {
    for (;;) {
      const current = this.held.get(key);
      if (!current || current.owner === owner) break;
      await current.done;
    }
    if (this.held.get(key)?.owner === owner) return;
    let release!: () => void;
    const done = new Promise<void>((r) => (release = r));
    this.held.set(key, { owner, done });
    this.releasers.set(`${owner}:${key}`, release);
  }

  releaseAll(owner: number): void {
    for (const [key, lock] of [...this.held]) {
      if (lock.owner !== owner) continue;
      this.held.delete(key);
      this.releasers.get(`${owner}:${key}`)?.();
      this.releasers.delete(`${owner}:${key}`);
    }
  }
}


export class UniqueIndex {
  private readonly keys = new Map<string, number>();

  constructor(readonly name: string) {}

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

  size(): number {
    return this.keys.size;
  }

  owners(): Map<string, number> {
    return new Map(this.keys);
  }
}
