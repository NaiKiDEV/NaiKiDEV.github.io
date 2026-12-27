import { emitTrace } from "../../../pattern-kit/bus";
import { commandQueued, commandSettled, commandStarted, eventFailed, is, stateChanged, type EventDef, type StoreEvent } from "../example/kernel/store";
import type { Timeline } from "../example/kernel/timeline";
import { compact } from "../panel/rows";

const BUILTIN: readonly EventDef<unknown>[] = [commandQueued, commandStarted, commandSettled, stateChanged, eventFailed];
const MAX_CAUSES = 400;

export interface Started {
  readonly command: number;
  readonly trace: number;
}

const traceOf = new Map<number, number>();
let click: number | null = null;
let started: Started | null = null;

export function isBuiltin(e: StoreEvent): boolean {
  return BUILTIN.includes(e.def);
}

function payload(data: unknown): string {
  if (data === undefined) return "";
  return typeof data === "string" ? JSON.stringify(data) : compact(data);
}

function link(id: number, trace: number): void {
  traceOf.set(id, trace);
  for (const old of traceOf.keys()) {
    if (traceOf.size <= MAX_CAUSES) break;
    traceOf.delete(old);
  }
}

function causeOf(id: number | null): number | null {
  return id === null ? null : (traceOf.get(id) ?? null);
}

function traceEvent(store: string, e: StoreEvent): void {
  if (is(e, commandQueued)) {
    const from = e.data.causedBy === null ? click : causeOf(e.data.causedBy);
    if (from !== null) link(e.data.id, from);
    return;
  }
  if (is(e, commandStarted)) {
    const trace = emitTrace({ layer: "logic", piece: store, label: `${store}.${e.data.name}(${payload(e.data.data)})`, from: causeOf(e.data.id) });
    link(e.data.id, trace.id);
    started = { command: e.data.id, trace: trace.id };
    return;
  }
  if (is(e, commandSettled) && e.data.status !== "handled") {
    emitTrace({ layer: "logic", piece: store, label: `${store}.${e.data.command.name} ${e.data.status}`, tone: "error", from: causeOf(e.data.command.id) });
    return;
  }
  if (isBuiltin(e)) return;
  link(e.id, emitTrace({ layer: "logic", piece: store, label: `${store} emits ${e.def.name}`, detail: payload(e.data), tone: "return", from: causeOf(e.causedBy) }).id);
}

export function traceTimeline(timeline: Timeline, isCurrent: () => boolean): void {
  let seen = timeline.entries().at(-1)?.event.id ?? 0;
  timeline.subscribe(() => {
    if (!isCurrent()) return;
    for (const entry of timeline.entries()) {
      if (entry.event.id > seen) traceEvent(entry.store, entry.event);
    }
    seen = timeline.entries().at(-1)?.event.id ?? seen;
  });
}

export function requestCause(): Started | null {
  return started;
}

export function noteAnswer(cause: Started | null, answer: number): void {
  if (cause) link(cause.command, answer);
}

export function traceClick(target: Element): void {
  const button = target.closest("button");
  if (!button || button.disabled) return;
  const product = button.closest<HTMLElement>("[data-product]")?.dataset.product;
  const label = product ? `Add (${product})` : button.closest(".ce-notices") ? "Dismiss" : null;
  if (label === null) return;
  const { id } = emitTrace({ layer: "presentation", piece: "ui", label, from: null });
  click = id;
  setTimeout(() => {
    if (click === id) click = null;
  }, 0);
}
