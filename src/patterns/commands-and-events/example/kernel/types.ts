export type Args<D> = [undefined] extends [D] ? [data?: D] : [data: D];

export interface CommandDef<D> {
  readonly name: string;
  readonly payload?: D;
}

export interface EventDef<D> {
  readonly name: string;
  readonly payload?: D;
}

export interface Command<D = unknown> {
  readonly id: number;
  readonly name: string;
  readonly data: D;
  readonly causedBy: number | null;
}

export interface StoreEvent<D = unknown> {
  readonly id: number;
  readonly def: EventDef<D>;
  readonly data: D;
  readonly causedBy: number | null;
}

export type Status = "handled" | "failed" | "invalid";
export type Result = { status: Status; error?: unknown };
export type Queue = <D>(
  def: CommandDef<D>,
  ...args: Args<D>
) => Promise<Result>;
export type Listener = (event: StoreEvent) => void;

export interface CommandContext<S> {
  readonly state: S;
  setState(next: S | ((prev: S) => S)): void;
  emit<D>(def: EventDef<D>, ...args: Args<D>): void;
}

export interface EventContext<S> {
  readonly state: S;
  readonly queue: Queue;
}

export type CommandHandler<S, D> = (ctx: CommandContext<S>, data: D) => unknown;
export type EventHandler<S, D> = (ctx: EventContext<S>, data: D) => void;

export interface Sealed<S> {
  readonly state: S;
  readonly queue: Queue;
  subscribe(listener: Listener): () => void;
}

export interface Store<S> extends Sealed<S> {
  addCommandHandler<D>(def: CommandDef<D>, run: CommandHandler<S, D>): this;
  addEventHandler<D>(def: EventDef<D>, run: EventHandler<S, D>): this;
}

export const command = <D = undefined>(name: string): CommandDef<D> => ({
  name,
});
export const event = <D = undefined>(name: string): EventDef<D> => ({ name });

export const commandQueued = event<Command>("commandQueued");
export const commandStarted = event<Command>("commandStarted");
export const commandSettled = event<Result & { command: Command }>(
  "commandSettled",
);
export const stateChanged = event<{ prev: unknown; next: unknown }>(
  "stateChanged",
);
export const eventFailed = event<{ event: StoreEvent; error: unknown }>(
  "eventFailed",
);

export function is<D>(e: StoreEvent, def: EventDef<D>): e is StoreEvent<D> {
  return e.def === def;
}
