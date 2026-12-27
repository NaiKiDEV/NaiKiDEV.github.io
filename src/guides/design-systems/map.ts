import { resolve, tierOf, type Resolved } from "../kit/resolve.ts";
import { BOX_OFFICE } from "../kit/tokens.ts";
import { elbow } from "../kit/wires.ts";
import { ROWS, START, overrides } from "./decisions.ts";

const GROUPS = [
  ["color.red.600", "color.teal.600", "color.indigo.600"],
  ["color.red.300", "color.teal.300", "color.indigo.300"],
  ["color.neutral.0", "color.neutral.50", "color.neutral.950"],
  ["radius.none", "radius.md", "radius.lg", "radius.xl", "radius.pill"],
] as const;

const ROW = 22;
const GAP = 10;
const USE = 26;
const USE_GAP = 32;

export const WIRE_A = 160;
export const WIRE_B = 146;

export interface Spot {
  readonly path: string;
  readonly y: number;
}

export interface RoleSpot extends Spot {
  readonly lane: number;
  readonly uses: readonly Spot[];
}

export const PRIMITIVES: readonly Spot[] = GROUPS.flatMap((group, g) => {
  const before = GROUPS.slice(0, g).reduce((n, other) => n + other.length * ROW + GAP, 0);
  return group.map((path, i) => ({ path, y: before + i * ROW + ROW / 2 }));
});

export const MAP_HEIGHT = GROUPS.reduce((n, group) => n + group.length * ROW, 0) + (GROUPS.length - 1) * GAP;

export function roleOf(resolved: Resolved, component: string): string {
  return tierOf(resolved.get(component)?.chain ?? [], resolved, "semantic") ?? "";
}

export function primitiveOf(resolved: Resolved, path: string): string {
  return tierOf(resolved.get(path)?.chain ?? [], resolved, "primitive") ?? "";
}

export function primitiveY(path: string): number {
  const found = PRIMITIVES.find((p) => p.path === path);
  if (!found) throw new Error(`No place on the map for ${path}`);
  return found.y;
}

const START_TOKENS = resolve(BOX_OFFICE, { mode: START.mode, overrides: overrides(START) });
const ROLE_PATHS = [...new Set(ROWS.map((path) => roleOf(START_TOKENS, path)))];

export const ROLES: readonly RoleSpot[] = ROLE_PATHS.map((path, i) => {
  const uses = ROWS.filter((row) => roleOf(START_TOKENS, row) === path);
  const before = ROLE_PATHS.slice(0, i).reduce((n, other) => n + ROWS.filter((row) => roleOf(START_TOKENS, row) === other).length * USE + USE_GAP, 0);
  const spots = uses.map((use, u) => ({ path: use, y: before + u * USE + USE / 2 }));
  return { path, lane: 40 + i * 24, uses: spots, y: (spots[0].y + spots[spots.length - 1].y) / 2 };
});

export function aliasWire(role: RoleSpot, from: number): string {
  return elbow({ x: 0, y: from }, { x: WIRE_A, y: role.y }, role.lane);
}

export function useWire(role: RoleSpot, use: Spot): string {
  return elbow({ x: 0, y: role.y }, { x: WIRE_B, y: use.y }, WIRE_B / 2);
}

export const PARTS: Readonly<Record<(typeof ROWS)[number], string>> = {
  "button.primary.background": '.ds-button:not([data-variant="secondary"])',
  "seat.selected.background": '.ds-seat[data-state="selected"]',
  "button.primary.text": '.ds-button:not([data-variant="secondary"])',
  "screen.background": ".ds-screen, .fl-art",
  "button.radius": ".ds-button",
  "field.radius": ".ds-input",
  "seat.radius": ".ds-seat",
  "card.radius": ".ds-card, .ds-screen",
};
