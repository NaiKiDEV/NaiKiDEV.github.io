export type Entity = number;

export const INDEX_LIMIT = 1 << 20;

export function entityOf(index: number, generation: number): Entity {
  return generation * INDEX_LIMIT + index;
}

export function indexOf(entity: Entity): number {
  return entity % INDEX_LIMIT;
}

export function generationOf(entity: Entity): number {
  return Math.floor(entity / INDEX_LIMIT);
}

export class Entities {
  generations: number[] = [];
  live: boolean[] = [];
  free: number[] = [];
  count = 0;

  allocate(): Entity {
    const reused = this.free.pop();
    const index = reused ?? this.generations.length;
    if (reused === undefined) {
      if (index >= INDEX_LIMIT) throw new Error("Out of entity indices");
      this.generations.push(0);
      this.live.push(false);
    }
    this.live[index] = true;
    this.count++;
    return entityOf(index, this.generations[index] ?? 0);
  }

  release(entity: Entity): boolean {
    if (!this.alive(entity)) return false;
    const index = indexOf(entity);
    this.live[index] = false;
    this.generations[index] = (this.generations[index] ?? 0) + 1;
    this.free.push(index);
    this.count--;
    return true;
  }

  alive(entity: Entity): boolean {
    const index = indexOf(entity);
    return this.live[index] === true && this.generations[index] === generationOf(entity);
  }

  current(index: number): Entity | null {
    return this.live[index] ? entityOf(index, this.generations[index] ?? 0) : null;
  }

  get size(): number {
    return this.generations.length;
  }

  copy(): Entities {
    const out = new Entities();
    out.generations = [...this.generations];
    out.live = [...this.live];
    out.free = [...this.free];
    out.count = this.count;
    return out;
  }
}
