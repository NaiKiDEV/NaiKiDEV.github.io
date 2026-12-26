export type Work<T> = Generator<void, T>;

export class Task<T> {
  private readonly make: () => Work<T>;
  private work: Work<T> | null = null;
  private result: T | null = null;

  constructor(make: () => Work<T>) {
    this.make = make;
  }

  get value(): T | null {
    return this.result;
  }

  advance(): boolean {
    if (this.result !== null) return true;
    this.work ??= this.make();
    const r = this.work.next();
    if (!r.done) return false;
    this.result = r.value;
    this.work = null;
    return true;
  }

  finish(): T {
    while (!this.advance());
    return this.result!;
  }

  *wait(): Work<T> {
    while (!this.advance()) yield;
    return this.result!;
  }
}

export class Queue {
  private readonly waiting: Task<unknown>[];
  private timer = 0;
  private readonly budget: number;
  private readonly done: (task: Task<unknown>) => void;

  constructor(tasks: readonly Task<unknown>[], budget: number, done: (task: Task<unknown>) => void) {
    this.waiting = [...tasks];
    this.budget = budget;
    this.done = done;
  }

  first(...tasks: readonly Task<unknown>[]): void {
    for (const t of [...tasks].reverse()) {
      if (t.value !== null) continue;
      const at = this.waiting.indexOf(t);
      if (at >= 0) this.waiting.splice(at, 1);
      this.waiting.unshift(t);
    }
    this.start();
  }

  start(): void {
    if (!this.timer && this.waiting.length) this.timer = window.setTimeout(() => this.slice(), 8);
  }

  private slice(): void {
    this.timer = 0;
    const until = performance.now() + this.budget;
    const finished: Task<unknown>[] = [];
    while (this.waiting.length && performance.now() < until) {
      const t = this.waiting[0]!;
      if (!t.advance()) continue;
      this.waiting.splice(this.waiting.indexOf(t), 1);
      finished.push(t);
    }
    this.start();
    for (const t of finished) this.done(t);
  }
}
