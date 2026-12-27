import { contrast, ratio } from "../kit/color.ts";
import type { Overrides, Resolved } from "../kit/resolve.ts";
import type { Mode } from "../kit/tokens.ts";

export type Hue = "red" | "teal" | "indigo" | "gold";

export interface RoleState {
  readonly mode: Mode;
  readonly hue: Hue;
}

export const ROLE_START: RoleState = { mode: "light", hue: "red" };

export const ROLE_CHOICES = {
  mode: [
    { id: "light", label: "Light" },
    { id: "dark", label: "Dark" },
  ],
  hue: [
    { id: "red", label: "Red" },
    { id: "teal", label: "Teal" },
    { id: "indigo", label: "Indigo" },
    { id: "gold", label: "Gold" },
  ],
} as const;

const HOVER: Record<Hue, { light: string; dark: string }> = {
  red: { light: "700", dark: "200" },
  teal: { light: "700", dark: "200" },
  indigo: { light: "700", dark: "200" },
  gold: { light: "600", dark: "300" },
};

export function roleOverrides(hue: Hue): Overrides {
  return {
    "color.action.background": { light: `{color.${hue}.600}`, dark: `{color.${hue}.300}` },
    "color.action.background-hover": { light: `{color.${hue}.${HOVER[hue].light}}`, dark: `{color.${hue}.${HOVER[hue].dark}}` },
  };
}

export function roleState(values: Readonly<Record<string, string>>): RoleState {
  const mode = values.mode === "dark" ? "dark" : "light";
  const hue = (["red", "teal", "indigo", "gold"] as const).find((h) => h === values.hue) ?? ROLE_START.hue;
  return { mode, hue };
}

export interface Pair {
  readonly id: string;
  readonly role: string;
  readonly on: string;
  readonly fg: string;
  readonly bg: string;
  readonly needed: number | null;
  readonly text: boolean;
}

export const PAIRS: readonly Pair[] = [
  { id: "c-text", role: "Default text", on: "Raised surface", fg: "color.text.default", bg: "color.surface.raised", needed: 4.5, text: true },
  { id: "c-muted", role: "Muted text", on: "Page", fg: "color.text.muted", bg: "color.surface.page", needed: 4.5, text: true },
  { id: "c-on-action", role: "Text on action", on: "Action", fg: "color.text.on-action", bg: "color.action.background", needed: 4.5, text: true },
  { id: "c-danger", role: "Danger", on: "Page", fg: "color.status.danger", bg: "color.surface.page", needed: 4.5, text: true },
  { id: "c-action", role: "Action", on: "Page", fg: "color.action.background", bg: "color.surface.page", needed: 3, text: false },
  { id: "c-held", role: "Held seat", on: "Page", fg: "color.seat.held", bg: "color.surface.page", needed: 3, text: false },
  { id: "c-border", role: "Control border", on: "Page", fg: "color.border.strong", bg: "color.surface.page", needed: 3, text: false },
  { id: "c-focus", role: "Focus ring", on: "Page", fg: "color.focus.ring", bg: "color.surface.page", needed: 3, text: false },
  { id: "c-divider", role: "Divider", on: "Page", fg: "color.border.default", bg: "color.surface.page", needed: null, text: false },
];

function stepName(resolved: Resolved, path: string): string {
  const chain = resolved.get(path)?.chain ?? [];
  const primitive = chain[chain.length - 1] ?? "";
  const [, hue = "", step = ""] = primitive.split(".");
  return `${hue.charAt(0).toUpperCase()}${hue.slice(1)} ${step}`;
}

export interface PairRow {
  readonly fg: string;
  readonly bg: string;
  readonly step: string;
  readonly ratio: string;
  readonly needed: string;
  readonly result: "Passes" | "Fails" | "";
}

export function pairRow(resolved: Resolved, pair: Pair): PairRow {
  const fg = resolved.get(pair.fg)?.value ?? "#000000";
  const bg = resolved.get(pair.bg)?.value ?? "#ffffff";
  const value = contrast(fg, bg);
  const passes = pair.needed === null ? null : Math.floor(value * 100) / 100 >= pair.needed;
  return {
    fg,
    bg,
    step: stepName(resolved, pair.fg),
    ratio: ratio(value),
    needed: pair.needed === null ? "None" : `${pair.needed}:1`,
    result: passes === null ? "" : passes ? "Passes" : "Fails",
  };
}
