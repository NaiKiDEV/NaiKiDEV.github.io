import type { Cell } from "./compare.ts";
import { apply, plan, type Applied, type State, type World } from "./model.ts";
import { sceneOf, type Scene, type SceneInput } from "./scene.ts";
import { filmOf, merge, showing, type Film, type Turn } from "./timeline.ts";

export type Mode = "lock" | "open" | "saved";
export type Outcome = "applied" | "nothing" | "refused" | "failed";

export const MODES: readonly { readonly id: Mode; readonly label: string }[] = [
  { id: "lock", label: "With locking" },
  { id: "open", label: "Without locking" },
  { id: "saved", label: "Saved plan" },
];

export interface Run {
  readonly start: number;
  readonly from: number;
  readonly end: number;
  readonly read: number;
  readonly wrote: number | null;
  readonly outcome: Outcome;
  readonly message: string;
}

export interface Race {
  readonly mode: Mode;
  readonly runs: readonly [Run, Run];
  readonly film: Film;
  readonly state: State;
  readonly world: World;
}

const LEAD = 350;
const LATE = 420;
const CHECK = 700;

function counts(applied: Applied): string {
  const found = /Resources: (.*)\.$/.exec(applied.message)?.[1];
  if (!found) return applied.message;
  return found.split(", ").filter((part) => !part.startsWith("0 ")).join(", ") || "no changes";
}

function outcomeOf(applied: Applied, from: State): Outcome {
  if (applied.failed.length) return "failed";
  return applied.state.serial === from.serial ? "nothing" : "applied";
}

function rewrite(before: Scene, films: readonly Film[], after: Scene, at: number): Turn[] {
  const played = merge(films).turns;
  const out: Turn[] = [];
  for (const row of before.rows) {
    if (row.band !== 0 || !row.address) continue;
    const next: Cell | null = after.rows.find((r) => r.band === 0 && r.address === row.address)?.state ?? null;
    if (showing(row, "state", played, Infinity).cell?.sig !== next?.sig) out.push({ row: row.key, slot: "state", at, cell: next });
  }
  return out;
}

export function race(input: SceneInput, before: Scene, mode: Mode): Race | null {
  const { text, state } = input.main;
  const first = apply({ text, state, world: input.world });
  if (!first) return null;
  const at = (s: State, world: World): Scene => sceneOf({ ...input, main: { ...input.main, state: s }, world });
  const afterFirst = at(first.state, first.world);
  const film1 = filmOf(before, afterFirst, plan({ text, state, world: input.world }), first, { offset: LEAD });
  const end1 = Math.max(film1.duration, LEAD + CHECK);
  const run1: Run = { start: 0, from: LEAD, end: end1, read: state.serial, wrote: first.state.serial === state.serial ? null : first.state.serial, outcome: outcomeOf(first, state), message: counts(first) };

  if (mode === "saved") {
    const stale = first.state.serial !== state.serial;
    const from = end1 + 200;
    const run2: Run = { start: from, from, end: from + CHECK, read: state.serial, wrote: null, outcome: stale ? "refused" : "nothing", message: stale ? "Saved plan is stale" : "no changes" };
    return { mode, runs: [run1, run2], film: film1, state: first.state, world: first.world };
  }

  if (mode === "lock") {
    const second = apply({ text, state: first.state, world: first.world });
    if (!second) return null;
    const from = end1 + 150;
    const film2 = filmOf(afterFirst, at(second.state, second.world), plan({ text, state: first.state, world: first.world }), second, { run: 1, offset: from });
    const end = Math.max(film2.duration, from + CHECK);
    const run2: Run = { start: LATE, from, end, read: first.state.serial, wrote: second.state.serial === first.state.serial ? null : second.state.serial, outcome: outcomeOf(second, first.state), message: counts(second) };
    return { mode, runs: [run1, run2], film: merge([film1, film2]), state: second.state, world: second.world };
  }

  const second = apply({ text, state, world: first.world });
  if (!second) return null;
  const final = second.state.serial === state.serial ? first.state : second.state;
  const afterSecond = at(final, second.world);
  const made = new Map<string, Cell>();
  for (const r of afterFirst.rows) if (r.band === 0 && r.real && r.real.look !== "slot" && !before.rows.some((b) => b.real?.object === r.real?.object)) made.set(r.key, r.real);
  const film2 = filmOf(before, afterSecond, plan({ text, state, world: first.world }), second, { run: 1, offset: LEAD + LATE, beside: made });
  const end = Math.max(film2.duration, film1.duration + 300, LEAD + LATE + CHECK);
  const turns = rewrite(before, [film1, film2], afterSecond, end - 60);
  const film = merge([film1, film2, { jobs: [], turns, parcels: [], pulses: [], duration: end }]);
  const run2: Run = { start: LATE, from: LEAD + LATE, end, read: state.serial, wrote: second.state.serial === state.serial ? null : second.state.serial, outcome: outcomeOf(second, state), message: counts(second) };
  return { mode, runs: [run1, run2], film, state: final, world: second.world };
}
