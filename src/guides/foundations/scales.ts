import type { Overrides } from "../kit/resolve.ts";

export type Grid = "4" | "8";
export type Density = "comfortable" | "compact";

export interface ScaleState {
  readonly base: number;
  readonly ratio: number;
  readonly grid: Grid;
  readonly density: Density;
}

export const SCALE_START: ScaleState = { base: 14, ratio: 1.2, grid: "4", density: "comfortable" };

export const SCALE_CHOICES = {
  base: [
    { id: "13", label: "13px" },
    { id: "14", label: "14px" },
    { id: "16", label: "16px" },
  ],
  ratio: [
    { id: "1.125", label: "1.125" },
    { id: "1.2", label: "1.2" },
    { id: "1.25", label: "1.25" },
    { id: "1.333", label: "1.333" },
  ],
  grid: [
    { id: "4", label: "4-based" },
    { id: "8", label: "8-based" },
  ],
  density: [
    { id: "comfortable", label: "Comfortable" },
    { id: "compact", label: "Compact" },
  ],
} as const;

export function scaleState(values: Readonly<Record<string, string>>): ScaleState {
  const base = Number(values.base);
  const ratio = Number(values.ratio);
  return {
    base: [13, 14, 16].includes(base) ? base : SCALE_START.base,
    ratio: [1.125, 1.2, 1.25, 1.333].includes(ratio) ? ratio : SCALE_START.ratio,
    grid: values.grid === "8" ? "8" : "4",
    density: values.density === "compact" ? "compact" : "comfortable",
  };
}

export function allStates(): ScaleState[] {
  const out: ScaleState[] = [];
  for (const b of SCALE_CHOICES.base)
    for (const r of SCALE_CHOICES.ratio)
      for (const g of SCALE_CHOICES.grid)
        for (const d of SCALE_CHOICES.density) out.push(scaleState({ base: b.id, ratio: r.id, grid: g.id, density: d.id }));
  return out;
}

export const TYPE_ROLES = [
  { id: "t-display", label: "Display", step: 4, paths: ["font.size.display"] },
  { id: "t-title", label: "Title", step: 2, paths: ["font.size.title"] },
  { id: "t-body", label: "Body and label", step: 0, paths: ["font.size.body", "font.size.label"] },
  { id: "t-small", label: "Small", step: -1, paths: ["font.size.small"] },
] as const;

export interface TypeRow {
  readonly id: string;
  readonly label: string;
  readonly step: string;
  readonly exact: string;
  readonly used: number;
}

export function typeRows(s: ScaleState): TypeRow[] {
  return TYPE_ROLES.map((r) => {
    const exact = s.base * s.ratio ** r.step;
    return { id: r.id, label: r.label, step: r.step > 0 ? `+${r.step}` : String(r.step), exact: exact.toFixed(2), used: Math.round(exact) };
  });
}

export const SPACE_SCALES: Readonly<Record<Grid, readonly number[]>> = {
  "4": [4, 8, 12, 16, 20, 24, 32],
  "8": [4, 8, 16, 24, 32, 48],
};

const COMFORTABLE: Readonly<Record<Grid, Spacing>> = {
  "4": { inset: 16, stack: 12, row: 12, controlY: 8, controlX: 16 },
  "8": { inset: 24, stack: 16, row: 16, controlY: 8, controlX: 16 },
};

export interface Spacing {
  readonly inset: number;
  readonly stack: number;
  readonly row: number;
  readonly controlY: number;
  readonly controlX: number;
}

function stepDown(scale: readonly number[], value: number): number {
  const at = scale.indexOf(value);
  return at > 0 ? scale[at - 1] : value;
}

export function spacing(s: ScaleState): Spacing {
  const base = COMFORTABLE[s.grid];
  if (s.density === "comfortable") return base;
  const scale = SPACE_SCALES[s.grid];
  return {
    inset: stepDown(scale, base.inset),
    stack: stepDown(scale, base.stack),
    row: stepDown(scale, base.row),
    controlY: stepDown(scale, base.controlY),
    controlX: stepDown(scale, base.controlX),
  };
}

export const SPACE_ROLES = [
  { key: "inset", label: "Screen padding" },
  { key: "stack", label: "Gap between blocks" },
  { key: "row", label: "Row padding" },
  { key: "controlY", label: "Button padding, top and bottom" },
  { key: "controlX", label: "Button padding, sides" },
] as const;

export function usedSteps(sp: Spacing): Set<number> {
  return new Set(SPACE_ROLES.map((r) => sp[r.key]));
}

export function scaleOverrides(s: ScaleState): Overrides {
  const out: Record<string, string> = {};
  for (const row of typeRows(s)) for (const path of TYPE_ROLES.find((r) => r.id === row.id)?.paths ?? []) out[path] = `${row.used}px`;
  const sp = spacing(s);
  out["space.inset"] = `${sp.inset}px`;
  out["space.stack"] = `${sp.stack}px`;
  out["space.control.y"] = `${sp.controlY}px`;
  out["space.control.x"] = `${sp.controlX}px`;
  return out;
}

export function rowVar(s: ScaleState): string {
  return `${spacing(s).row}px`;
}
