import { useSyncExternalStore } from "react";
import { nextShown, type Beat } from "./pace.ts";

export type Layer = "presentation" | "logic" | "services" | "server";

export const LAYERS: readonly Layer[] = ["presentation", "logic", "services", "server"];

export type TraceTone = "call" | "return" | "error";

export interface Exchange {
  readonly method: string;
  readonly url: string;
  readonly requestType?: string;
  readonly requestBody?: string;
  readonly status?: number;
  readonly responseType?: string;
  readonly responseBody?: string;
  readonly failed?: string;
}

export interface Trace {
  readonly id: number;
  readonly at: number;
  readonly layer: Layer;
  readonly piece: string;
  readonly label: string;
  readonly detail?: string;
  readonly tone: TraceTone;
  readonly http?: Exchange;
  readonly from?: number | null;
  readonly shown: number;
}

type TraceInput = Omit<Trace, "id" | "at" | "tone" | "shown"> & { readonly tone?: TraceTone };

export interface StepState {
  readonly index: number | null;
  readonly play: string | null;
  readonly entry: number;
}

export interface LessonSnapshot {
  readonly step: StepState;
  readonly traces: readonly Trace[];
}

type Listener = () => void;
type TraceListener = (trace: Trace) => void;

interface Registry {
  snapshot: LessonSnapshot;
  listeners: Set<Listener>;
  traceListeners: Set<TraceListener>;
  nextId: number;
  last: Beat | null;
}

const MAX_TRACES = 160;
const INITIAL: LessonSnapshot = { step: { index: null, play: null, entry: 0 }, traces: [] };
const KEY = Symbol.for("naikidev.lesson-bus");

function registry(): Registry {
  const host = globalThis as typeof globalThis & { [KEY]?: Registry };
  host[KEY] ??= { snapshot: INITIAL, listeners: new Set(), traceListeners: new Set(), nextId: 1, last: null };
  return host[KEY];
}

function publish(next: LessonSnapshot): void {
  const r = registry();
  r.snapshot = next;
  r.listeners.forEach((listener) => listener());
}

export function getLesson(): LessonSnapshot {
  return registry().snapshot;
}

export function setStep(index: number | null, play: string | null): void {
  const { snapshot } = registry();
  const step: StepState = { index, play, entry: snapshot.step.entry + 1 };
  publish({ ...snapshot, step });
}

function isWaiting(traces: readonly Trace[]): boolean {
  let open = 0;
  for (const { http } of traces) {
    if (http) open += http.status === undefined && http.failed === undefined ? 1 : -1;
  }
  return open > 0;
}

export function emitTrace(input: TraceInput): Trace {
  const r = registry();
  const at = performance.now();
  const shown = nextShown(r.last, at, isWaiting(r.snapshot.traces));
  const trace: Trace = { tone: "call", ...input, id: r.nextId++, at, shown };
  r.last = { at, shown };
  publish({ ...r.snapshot, traces: [...r.snapshot.traces, trace].slice(-MAX_TRACES) });
  r.traceListeners.forEach((listener) => listener(trace));
  return trace;
}

export function clearTraces(): void {
  const r = registry();
  r.last = null;
  if (r.snapshot.traces.length > 0) publish({ ...r.snapshot, traces: [] });
}

export function subscribeLesson(listener: Listener): () => void {
  const { listeners } = registry();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function onTrace(listener: TraceListener): () => void {
  const { traceListeners } = registry();
  traceListeners.add(listener);
  return () => {
    traceListeners.delete(listener);
  };
}

export function useLesson(): LessonSnapshot {
  return useSyncExternalStore(subscribeLesson, getLesson, () => INITIAL);
}
