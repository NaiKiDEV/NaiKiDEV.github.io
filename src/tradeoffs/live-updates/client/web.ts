export type Column = "todo" | "doing" | "review" | "done";

export interface Card {
  readonly id: string;
  readonly title: string;
  readonly column: Column;
}

export interface Change {
  readonly id: number;
  readonly card: string;
  readonly to: Column;
  readonly by: string;
}

export interface Snapshot {
  readonly version: number;
  readonly cards: readonly Card[];
}

export interface Batch {
  readonly changes: readonly Change[];
}

export interface Board {
  readonly version: number;
  apply(changes: readonly Change[]): void;
  replace(snapshot: Snapshot): void;
}

export interface Web {
  readonly fetch: typeof fetch;
  readonly EventSource: typeof EventSource;
  readonly WebSocket: typeof WebSocket;
  readonly document: Pick<Document, "hidden" | "addEventListener">;
  setTimeout(handler: () => void, ms: number): number;
  clearTimeout(id: number): void;
}

export const fromWindow = (): Web => window;
