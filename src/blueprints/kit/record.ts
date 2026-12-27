import type { Arrow, HopOptions, Part, RunContext, Runner, Tone, View } from "./types.ts";

export interface Hop {
  readonly t0: number;
  readonly t1: number;
  readonly arrow: string;
  readonly from: string;
  readonly to: string;
  readonly back: boolean;
  readonly call: boolean;
  readonly tone: Tone;
  readonly label: string;
  readonly carry: string;
}

export interface Mark {
  readonly text: string;
  readonly tone?: Tone;
}

export interface Fault {
  readonly t: number;
  readonly piece: string;
}

export interface Frame {
  readonly t: number;
  readonly marks: ReadonlyMap<string, Mark>;
  readonly view: View;
}

export interface Tape {
  readonly length: number;
  readonly hops: readonly Hop[];
  readonly frames: readonly Frame[];
  readonly faults: readonly Fault[];
}

export interface RecordInput {
  readonly variant: string;
  readonly tone: Tone;
  readonly runner: Runner;
  readonly arrow: (id: string) => Arrow | null;
  readonly view: () => View;
  readonly marks: () => ReadonlyMap<string, Mark>;
}

interface Timer {
  readonly at: number;
  readonly order: number;
  readonly fire: () => void;
}

const MAX_TIMERS = 4000;
const HOP_MS = 420;

const soon = (globalThis as { setImmediate?: (fn: () => void) => void }).setImmediate ?? channelTurn();

function channelTurn(): (fn: () => void) => void {
  const channel = new MessageChannel();
  const waiting: (() => void)[] = [];
  channel.port1.onmessage = () => waiting.shift()?.();
  return (fn) => {
    waiting.push(fn);
    channel.port2.postMessage(0);
  };
}

function turn(): Promise<void> {
  return new Promise((resolve) => soon(resolve));
}

export function partState(part: Part): string {
  return JSON.stringify(part.kind === "draw" ? { kind: part.kind, id: part.id, h: part.h, state: part.state } : part);
}

export function viewState(view: View): string {
  return Object.keys(view)
    .sort()
    .map((id) => `${id}:${(view[id] ?? []).map(partState).join("|")}`)
    .join(";");
}

export async function record(input: RecordInput): Promise<Tape> {
  const hops: Hop[] = [];
  const faults: Fault[] = [];
  const frames: Frame[] = [];
  const marks = new Map(input.marks());
  const timers: Timer[] = [];
  let now = 0;
  let order = 0;
  let seen = "";

  const capture = (): void => {
    const view = input.view();
    const state = `${viewState(view)}#${[...marks].map(([id, m]) => `${id}=${m.text}/${m.tone ?? ""}`).join(";")}`;
    if (state === seen) return;
    seen = state;
    const last = frames[frames.length - 1];
    if (last && last.t === now) frames.pop();
    frames.push({ t: now, marks: new Map(marks), view });
  };

  const sleep = (ms: number): Promise<void> =>
    new Promise((resolve) => {
      timers.push({ at: now + Math.max(0, ms), order: order++, fire: resolve });
    });

  const context: RunContext = {
    variant: input.variant,
    signal: new AbortController().signal,
    async hop(id: string, label: string, options: HopOptions = {}) {
      const arrow = input.arrow(id);
      if (!arrow) throw new Error(`Arrow ${id} is not drawn in ${input.variant}`);
      const ms = options.ms ?? HOP_MS;
      const back = Boolean(options.back);
      hops.push({
        t0: now,
        t1: now + ms,
        arrow: id,
        from: back ? arrow.to : arrow.from,
        to: back ? arrow.from : arrow.to,
        back,
        call: arrow.kind !== "event",
        tone: options.tone ?? input.tone,
        label,
        carry: options.carry ?? "",
      });
      await sleep(ms);
    },
    mark(piece: string, text: string, tone?: Tone) {
      marks.set(piece, tone ? { text, tone } : { text });
      if (tone === "fail") faults.push({ t: now, piece });
    },
    wait: sleep,
  };

  capture();
  let done = false;
  let failure: unknown = null;
  const run = input.runner(context).then(
    () => {
      done = true;
    },
    (error: unknown) => {
      done = true;
      failure = error;
    },
  );

  for (let fired = 0; ; fired++) {
    await turn();
    capture();
    if (failure) throw failure;
    if (done) break;
    if (timers.length === 0) throw new Error(`The run in ${input.variant} waits for something outside its clock`);
    if (fired > MAX_TIMERS) throw new Error(`The run in ${input.variant} doesn't end`);
    let next = 0;
    for (let i = 1; i < timers.length; i++) {
      const a = timers[i]!;
      const b = timers[next]!;
      if (a.at < b.at || (a.at === b.at && a.order < b.order)) next = i;
    }
    const [timer] = timers.splice(next, 1);
    now = timer!.at;
    timer!.fire();
  }
  await run;
  const length = hops.reduce((end, hop) => Math.max(end, hop.t1), now);
  return { length, hops, frames, faults };
}

export function frameAt(tape: Tape, t: number): number {
  let low = 0;
  let high = tape.frames.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (tape.frames[middle]!.t <= t) low = middle;
    else high = middle - 1;
  }
  return low;
}

export interface Busy {
  readonly piece: string;
  readonly t0: number;
  readonly t1: number;
  readonly tone: Tone;
}

export function busySpans(tape: Tape): Busy[] {
  const open = new Map<string, Hop[]>();
  const spans: Busy[] = [];
  for (const hop of [...tape.hops].sort((a, b) => a.t0 - b.t0)) {
    if (!hop.back) {
      open.set(hop.arrow, [...(open.get(hop.arrow) ?? []), hop]);
      continue;
    }
    const list = open.get(hop.arrow) ?? [];
    const sent = list.pop();
    if (sent && hop.t0 > sent.t1) spans.push({ piece: hop.from, t0: sent.t1, t1: hop.t0, tone: sent.tone });
  }
  return spans;
}

export function lanesOf(tape: Tape): string[] {
  const lanes: string[] = [];
  for (const hop of tape.hops) for (const id of [hop.from, hop.to]) if (!lanes.includes(id)) lanes.push(id);
  for (const fault of tape.faults) if (!lanes.includes(fault.piece)) lanes.push(fault.piece);
  return lanes;
}

export function stopsOf(tape: Tape): number[] {
  const stops = new Set<number>([0, tape.length]);
  for (const hop of tape.hops) stops.add(hop.t1);
  return [...stops].sort((a, b) => a - b);
}
