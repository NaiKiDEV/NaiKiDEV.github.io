import { conflictsOn, type Plan, type System } from "./schedule.ts";
import type { ComponentType } from "./component.ts";

export type Mode = "batches" | "ready" | "split";

export const START = 92;
export const SYNC = 26;
export const PER_COMMAND = 4;
const SPLIT_FROM = 60;

export interface Bar {
  readonly system: System;
  readonly core: number;
  readonly start: number;
  readonly end: number;
  readonly rows: number;
  readonly from: number;
  readonly part: number;
  readonly parts: number;
}

export interface Wall {
  readonly step: number;
  readonly start: number;
  readonly end: number;
  readonly commands: number;
  readonly last: boolean;
}

export interface Batch {
  readonly index: number;
  readonly start: number;
  readonly end: number;
}

export interface Wait {
  readonly from: System;
  readonly to: System;
  readonly at: number;
  readonly on: readonly ComponentType[];
}

export interface Timeline {
  readonly bars: readonly Bar[];
  readonly walls: readonly Wall[];
  readonly batches: readonly Batch[];
  readonly waits: readonly Wait[];
  readonly cores: number;
  readonly end: number;
}

export interface Work {
  rows(system: string): number;
  recorded(system: string): number;
}

interface Phase {
  readonly systems: { readonly system: System; readonly batch: number }[];
  readonly step: number;
  readonly last: boolean;
  readonly applies: readonly string[];
}

function phasesOf(plan: Plan): Phase[] {
  const out: Phase[] = [];
  let systems: Phase["systems"] = [];
  plan.steps.forEach((s, step) => {
    if (s.kind === "system") systems.push({ system: s.system, batch: s.batch });
    else {
      out.push({ systems, step, last: s.last, applies: s.applies });
      systems = [];
    }
  });
  return out;
}

function firstFree(free: readonly number[]): number {
  let best = 0;
  free.forEach((t, i) => {
    if (t < free[best]!) best = i;
  });
  return best;
}

export function layout(plan: Plan, work: Work, cores: number, mode: Mode): Timeline {
  const bars: Bar[] = [];
  const walls: Wall[] = [];
  const batches: Batch[] = [];
  let now = 0;

  const place = (system: System, free: number[], from: number, core = firstFree(free)): Bar => {
    const rows = work.rows(system.name);
    const start = Math.max(free[core]!, from);
    const bar: Bar = { system, core, start, end: start + START + rows, rows, from: 0, part: 0, parts: 1 };
    free[core] = bar.end;
    bars.push(bar);
    return bar;
  };

  for (const phase of phasesOf(plan)) {
    const free = Array.from({ length: cores }, () => now);
    if (mode === "ready") {
      const waiting = phase.systems.map((s) => s.system);
      const done: Bar[] = [];
      let t = now;
      while (waiting.length) {
        const blocked = (s: System, i: number): boolean =>
          waiting.slice(0, i).some((o) => plan.systems.indexOf(o) < plan.systems.indexOf(s) && conflictsOn(o, s).length > 0) || done.some((b) => b.end > t && conflictsOn(b.system, s).length > 0);
        const idle = free.findIndex((f) => f <= t);
        const next = idle < 0 ? -1 : waiting.findIndex((s, i) => !blocked(s, i));
        if (next >= 0) {
          done.push(place(waiting.splice(next, 1)[0]!, free, t, idle));
          continue;
        }
        t = Math.min(...done.map((b) => b.end).filter((e) => e > t));
      }
      now = Math.max(now, ...free);
    } else {
      const indexes = [...new Set(phase.systems.map((s) => s.batch))];
      for (const index of indexes) {
        const start = now;
        free.fill(start);
        const systems = phase.systems.filter((s) => s.batch === index).map((s) => s.system);
        const large = mode === "split" && cores > 1 ? systems.filter((s) => work.rows(s.name) >= SPLIT_FROM) : [];
        for (const system of large) {
          const rows = work.rows(system.name);
          const at = Math.max(...free);
          let from = 0;
          for (let part = 0; part < cores; part++) {
            const share = Math.floor((rows * (part + 1)) / cores) - from;
            bars.push({ system, core: part, start: at, end: at + START + share, rows: share, from, part, parts: cores });
            free[part] = at + START + share;
            from += share;
          }
        }
        for (const system of systems) if (!large.includes(system)) place(system, free, start);
        now = Math.max(...free);
        batches.push({ index, start, end: now });
      }
    }
    const commands = phase.applies.reduce((n, name) => n + work.recorded(name), 0);
    walls.push({ step: phase.step, start: now, end: now + SYNC + commands * PER_COMMAND, commands, last: phase.last });
    now += SYNC + commands * PER_COMMAND;
  }
  return { bars, walls, batches, waits: waitsOf(plan, bars, walls), cores, end: now };
}

function waitsOf(plan: Plan, bars: readonly Bar[], walls: readonly Wall[]): Wait[] {
  const span = (s: System): { start: number; end: number } => {
    const own = bars.filter((b) => b.system === s);
    return { start: Math.min(...own.map((b) => b.start)), end: Math.max(...own.map((b) => b.end)) };
  };
  const out: Wait[] = [];
  plan.systems.forEach((to, i) => {
    const at = span(to).start;
    let best: Wait | null = null;
    let bestEnd = -1;
    for (const from of plan.systems.slice(0, i)) {
      const on = conflictsOn(from, to);
      const { end } = span(from);
      if (!on.length || end > at || end <= bestEnd) continue;
      if (walls.some((w) => w.start >= end && w.end <= at)) continue;
      best = { from, to, at, on };
      bestEnd = end;
    }
    if (best) out.push(best);
  });
  return out.sort((a, b) => a.at - b.at);
}
