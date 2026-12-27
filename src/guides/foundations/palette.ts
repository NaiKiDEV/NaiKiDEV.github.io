import type { Resolved } from "../kit/resolve.ts";
import { BOX_OFFICE } from "../kit/tokens.ts";
import { PAIRS } from "./roles.ts";

export interface Step {
  readonly path: string;
  readonly name: string;
  readonly value: string;
  readonly column: number;
}

export interface HueRange {
  readonly name: string;
  readonly steps: readonly Step[];
}

const capital = (word: string) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`;

export const HUE_RANGES: readonly HueRange[] = (() => {
  const ranges = new Map<string, Step[]>();
  let column = 0;
  for (const [path, def] of Object.entries(BOX_OFFICE.primitive)) {
    const [group, hue, step] = path.split(".");
    if (group !== "color" || typeof def.value !== "string" || !def.value.startsWith("#")) continue;
    const steps = ranges.get(hue) ?? [];
    steps.push({ path, name: step, value: def.value, column });
    ranges.set(hue, steps);
    column += 1;
  }
  return [...ranges].map(([hue, steps]) => ({ name: capital(hue), steps }));
})();

export const STEPS: readonly Step[] = HUE_RANGES.flatMap((h) => h.steps);

export interface Place {
  readonly column: number;
  readonly range: number;
}

export function placeOf(resolved: Resolved, role: string): Place {
  const chain = resolved.get(role)?.chain ?? [];
  const step = STEPS.find((s) => s.path === chain[chain.length - 1]);
  if (!step) throw new Error(`${role} doesn't end on a palette step`);
  return { column: step.column, range: HUE_RANGES.findIndex((h) => h.steps.includes(step)) };
}

export const MARKS = PAIRS.map((pair, row) => ({ id: pair.id, role: pair.role, path: pair.fg, row }));
