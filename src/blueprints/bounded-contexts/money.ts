export class Money {
  constructor(
    readonly amount: number,
    readonly currency: string,
  ) {}

  get minor(): number {
    return Math.round(this.amount * 100);
  }

  toString(): string {
    return `${this.amount.toFixed(2)} ${this.currency}`;
  }
}
