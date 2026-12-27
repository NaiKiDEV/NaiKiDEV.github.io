import { slot, toBeMade, type Cell, type Mark, type Row } from "./compare.ts";
import type { Applied, Change, Plan, Step, StepKind } from "./model.ts";
import type { Scene } from "./scene.ts";

export type Slot = "config" | "state" | "real" | "side";

export interface Job {
  readonly key: string;
  readonly address: string;
  readonly row: string;
  readonly kind: StepKind | "move";
  readonly start: number;
  readonly end: number;
  readonly run: number;
  readonly failed: boolean;
}

export interface Turn {
  readonly row: string;
  readonly slot: Slot;
  readonly at: number;
  readonly cell: Cell | null;
}

interface Parcel {
  readonly row: string;
  readonly from: Slot;
  readonly to: Slot;
  readonly start: number;
  readonly end: number;
  readonly marks: readonly Mark[];
  readonly sign: "" | "-";
}

interface Pulse {
  readonly from: string;
  readonly to: string;
  readonly start: number;
  readonly end: number;
}

export interface Film {
  readonly jobs: readonly Job[];
  readonly turns: readonly Turn[];
  readonly parcels: readonly Parcel[];
  readonly pulses: readonly Pulse[];
  readonly duration: number;
}

export const PARALLEL = 10;
export const GAP = 200;
export const LONGEST = 6500;
const COPY = 580;

const TAKES: Readonly<Record<StepKind | "move", number>> = {
  create: 1100,
  replacement: 1100,
  update: 1000,
  destroy: 800,
  deposed: 800,
  read: 900,
  import: 900,
  forget: 700,
  move: 700,
};

interface Slotted {
  readonly step: Step;
  readonly start: number;
  readonly end: number;
}

export function schedule(steps: readonly Step[], limit = PARALLEL): Slotted[] {
  const waiting = new Map(steps.map((s) => [s.key, s]));
  const done = new Map<string, number>();
  const running: Slotted[] = [];
  const out: Slotted[] = [];
  const held = new Set(steps.map((s) => s.key));
  let now = 0;
  while (waiting.size || running.length) {
    for (const s of [...waiting.values()]) {
      if (running.length >= limit) break;
      const needs = s.after.filter((k) => held.has(k));
      if (!needs.every((k) => done.has(k))) continue;
      const start = Math.max(now, ...needs.map((k) => (done.get(k) ?? 0) + GAP));
      const item = { step: s, start, end: start + TAKES[s.kind] };
      running.push(item);
      out.push(item);
      waiting.delete(s.key);
    }
    if (!running.length) break;
    running.sort((a, b) => a.end - b.end);
    const next = running.shift();
    if (!next) break;
    now = next.end;
    done.set(next.step.key, next.end);
  }
  return out;
}

function written(before: Cell | null, after: Cell | null, all: boolean): Mark[] {
  if (!before || !after) return [];
  return before.marks.map((m, i) => {
    const level = after.marks[i]?.level ?? m.level;
    return m.tone === "plain" && !all ? { ...m, level: "none" as const } : { ...m, level };
  });
}

function known(before: Cell, after: Cell | null): Cell {
  if (!after || !before.marks.some((m) => m.level === "unknown")) return before;
  const marks = before.marks.map((m, i) => ({ ...m, level: after.marks[i]?.level ?? m.level }));
  return { ...before, marks, sig: `${before.sig}|known` };
}

interface FilmOptions {
  readonly run?: number;
  readonly offset?: number;
  readonly beside?: ReadonlyMap<string, Cell>;
}

function copied(row: Row, next: Row | null, start: number): { readonly parcel: Parcel; readonly turns: readonly Turn[] } {
  const names = new Set(row.drift.map((d) => d.name));
  const marks = (row.real?.marks ?? []).map((m) => (names.has(m.name) ? m : { ...m, level: "none" as const, tone: "plain" as const }));
  const end = start + COPY;
  return {
    parcel: { row: row.key, from: "real", to: "state", start, end, marks, sign: "" },
    turns: [
      { row: row.key, slot: "state", at: end, cell: next?.state ?? null },
      { row: row.key, slot: "real", at: end, cell: next?.real ?? null },
    ],
  };
}

export function filmOf(before: Scene, after: Scene, plan: Plan, applied: Applied, options: FilmOptions = {}): Film {
  const run = options.run ?? 0;
  const offset = options.offset ?? 0;
  const skipped = new Set(applied.skipped);
  const failed = new Set(applied.failed.map((f) => f.address));
  const steps = plan.steps.filter((s) => !skipped.has(s.change.address) && !(failed.has(s.change.address) && s.kind === "deposed"));
  const placed = schedule(steps);
  const raw = Math.max(0, ...placed.map((p) => p.end));
  const k = raw > LONGEST ? LONGEST / raw : 1;
  const rowsBefore = new Map(before.rows.filter((r) => r.band === 0 && r.address).map((r) => [r.address, r]));
  const rowsAfter = new Map(after.rows.filter((r) => r.band === 0 && r.address).map((r) => [r.address, r]));
  const jobs: Job[] = [];
  const turns: Turn[] = [];
  const parcels: Parcel[] = [];

  const add = (row: Row, kind: StepKind | "move", key: string, start: number, end: number, change: Change): void => {
    const next = rowsAfter.get(change.address) ?? null;
    const d = end - start;
    const at = (p: number): number => start + d * p;
    const turn = (s: Slot, p: number, c: Cell | null): void => void turns.push({ row: row.key, slot: s, at: at(p), cell: c });
    const parcel = (from: Slot, to: Slot, a: number, b: number, marks: readonly Mark[], sign: "" | "-" = ""): void => void parcels.push({ row: row.key, from, to, start: at(a), end: at(b), marks, sign });
    const fails = failed.has(change.address) && kind !== "destroy";
    jobs.push({ key, address: change.address, row: row.key, kind, start, end, run, failed: fails });
    const config = row.config;
    const ready = config ? known(config, next?.config ?? null) : null;
    const makes = kind === "create" || kind === "replacement" || kind === "update" || kind === "read";
    if (makes && ready !== config) turn("config", 0, ready);
    const sent = written(config, next?.config ?? null, kind === "create" || kind === "replacement");
    const back = next?.real?.marks ?? [];
    if (fails) {
      parcel("config", "real", 0, 0.42, sent);
      if (kind === "replacement") turn("state", 0.9, slot("not in state"));
      return;
    }
    switch (kind) {
      case "create":
      case "replacement": {
        parcel("config", "real", 0, 0.42, sent);
        const old = options.beside?.get(row.key) ?? (change.action === "replace" && kind === "create" ? row.real : null);
        if (old) turn("side", 0.4, { ...old, tag: options.beside ? "run 1" : "old", face: `${old.face}|side`, sig: `${old.sig}|side` });
        turn("real", 0.42, next?.real ?? null);
        parcel("real", "state", 0.5, 0.88, back);
        turn("state", 0.88, next?.state ?? null);
        turn("config", 0.88, next?.config ?? null);
        break;
      }
      case "update": {
        const news = back.map((m, i) => (row.real?.marks[i]?.tone === "plain" ? { ...m, level: "none" as const } : { ...m, tone: "next" as const }));
        parcel("config", "real", 0, 0.42, sent);
        turn("real", 0.42, next?.real ?? null);
        parcel("real", "state", 0.5, 0.88, news);
        turn("state", 0.88, next?.state ?? null);
        turn("config", 0.88, next?.config ?? null);
        break;
      }
      case "destroy":
        parcel("state", "real", 0, 0.4, [], "-");
        turn("real", 0.45, change.action === "replace" ? toBeMade(change.type) : null);
        turn("state", 0.9, change.action === "replace" ? slot("not in state") : null);
        break;
      case "deposed":
        parcel("state", "side", 0, 0.4, [], "-");
        turn("side", 0.5, null);
        break;
      case "read":
        if (next?.real) {
          parcel("config", "real", 0, 0.4, sent);
          turn("real", 0.42, next.real);
          parcel("real", "state", 0.48, 0.88, next.state?.marks ?? []);
        } else parcel("config", "state", 0.1, 0.85, next?.state?.marks ?? []);
        turn("state", 0.88, next?.state ?? null);
        turn("config", 0.88, next?.config ?? null);
        break;
      case "import":
        parcel("real", "state", 0.1, 0.85, back);
        turn("real", 0.88, next?.real ?? null);
        turn("state", 0.88, next?.state ?? null);
        break;
      case "forget": {
        const free = after.rows.find((r) => r.object === row.object)?.real ?? row.real;
        turn("state", 0.6, slot("not in state"));
        turn("real", 0.6, free);
        break;
      }
      case "move":
        turn("state", 0.5, next?.state ?? null);
        break;
    }
  };

  for (const c of plan.moves) {
    const row = rowsBefore.get(c.address);
    if (row) add(row, "move", `m:${c.address}`, offset, offset + TAKES.move, c);
  }
  for (const p of placed) {
    const row = rowsBefore.get(p.step.change.address);
    if (row) add(row, p.step.kind, p.step.key, offset + p.start * k, offset + p.end * k, p.step.change);
  }

  const busy = new Set(jobs.map((j) => j.row));
  for (const row of before.rows) {
    if (row.band !== 0 || row.mode !== "managed" || !row.drift.length || busy.has(row.key)) continue;
    const copy = copied(row, rowsAfter.get(row.address) ?? null, offset + 80);
    parcels.push(copy.parcel);
    turns.push(...copy.turns);
  }

  const byKey = new Map(jobs.map((j) => [j.key, j]));
  const pulses: Pulse[] = [];
  for (const p of placed) {
    const to = byKey.get(p.step.key);
    if (!to) continue;
    for (const a of p.step.after) {
      const from = byKey.get(a);
      if (from && !from.failed) pulses.push({ from: `0|${a}`, to: `0|${p.step.key}`, start: from.end - 40, end: from.end + GAP });
    }
  }
  turns.sort((a, b) => a.at - b.at);
  return { jobs, turns, parcels, pulses, duration: Math.max(offset, ...jobs.map((j) => j.end), ...parcels.map((p) => p.end)) };
}

export function merge(films: readonly Film[]): Film {
  return {
    jobs: films.flatMap((f) => f.jobs),
    turns: films.flatMap((f) => f.turns).sort((a, b) => a.at - b.at),
    parcels: films.flatMap((f) => f.parcels),
    pulses: films.flatMap((f) => f.pulses),
    duration: Math.max(0, ...films.map((f) => f.duration)),
  };
}

interface Showing {
  readonly cell: Cell | null;
  readonly was: Cell | null;
  readonly since: number;
}

export function showing(row: Row, name: Slot, turns: readonly Turn[], t: number): Showing {
  let current: Cell | null = name === "side" ? null : row[name];
  let was: Cell | null = null;
  let since = -Infinity;
  for (const turn of turns) {
    if (turn.at > t) break;
    if (turn.row !== row.key || turn.slot !== name) continue;
    if (turn.cell?.sig === current?.sig) continue;
    was = current;
    current = turn.cell;
    since = turn.at;
  }
  return { cell: current, was, since };
}

export function refreshFilm(before: Scene, after: Scene): Film {
  const turns: Turn[] = [];
  const parcels: Parcel[] = [];
  let duration = 0;
  for (const row of before.rows) {
    if (row.band !== 0 || row.mode !== "managed" || !(row.drift.length || row.lost)) continue;
    const next = after.rows.find((r) => r.key === row.key) ?? null;
    if (row.lost) turns.push({ row: row.key, slot: "state", at: 400, cell: next?.state ?? slot("not in state") });
    else {
      const copy = copied(row, next, 80);
      parcels.push(copy.parcel);
      turns.push(...copy.turns);
    }
    duration = 760;
  }
  turns.sort((a, b) => a.at - b.at);
  return { jobs: [], turns, parcels, pulses: [], duration };
}
