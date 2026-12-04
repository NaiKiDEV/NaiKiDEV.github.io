import { emitTrace } from "../../../pattern-kit/bus";
import { commandQueued, commandSettled, commandStarted, eventFailed, is, stateChanged, type EventDef, type StoreEvent } from "../example/kernel/store";
import type { Timeline } from "../example/kernel/timeline";
import { compact } from "../panel/rows";

const BUILTIN: readonly EventDef<unknown>[] = [commandQueued, commandStarted, commandSettled, stateChanged, eventFailed];

export function isBuiltin(e: StoreEvent): boolean {
  return BUILTIN.includes(e.def);
}

function payload(data: unknown): string {
  if (data === undefined) return "";
  return typeof data === "string" ? JSON.stringify(data) : compact(data);
}

function traceEvent(store: string, e: StoreEvent): void {
  if (is(e, commandStarted)) {
    emitTrace({ layer: "logic", piece: store, label: `${store}.${e.data.name}(${payload(e.data.data)})` });
    return;
  }
  if (is(e, commandSettled) && e.data.status !== "handled") {
    emitTrace({ layer: "logic", piece: store, label: `${store}.${e.data.command.name} ${e.data.status}`, tone: "error" });
    return;
  }
  if (isBuiltin(e)) return;
  emitTrace({ layer: "logic", piece: store, label: `${store} emits ${e.def.name}`, detail: payload(e.data), tone: "return" });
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

export function traceClick(target: Element): void {
  const button = target.closest("button");
  if (!button || button.disabled) return;
  const product = button.closest<HTMLElement>("[data-product]")?.dataset.product;
  if (product) emitTrace({ layer: "presentation", piece: "ui", label: `Add (${product})` });
  else if (button.closest(".ce-notices")) emitTrace({ layer: "presentation", piece: "ui", label: "Dismiss" });
}
