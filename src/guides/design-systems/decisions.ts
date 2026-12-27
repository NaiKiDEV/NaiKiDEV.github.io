import { tierOf, type Overrides, type Resolved } from "../kit/resolve.ts";
import type { Mode, TokenType } from "../kit/tokens.ts";

export type Action = "red" | "teal" | "indigo";
export type Corners = "square" | "soft" | "round";
export type KitSource = "tokens" | "copy";

export interface Decisions {
  readonly action: Action;
  readonly corners: Corners;
  readonly mode: Mode;
  readonly kit: KitSource;
}

export const START: Decisions = { action: "red", corners: "soft", mode: "light", kit: "tokens" };

export const CHOICES = {
  action: [
    { id: "red", label: "Red" },
    { id: "teal", label: "Teal" },
    { id: "indigo", label: "Indigo" },
  ],
  corners: [
    { id: "square", label: "Square" },
    { id: "soft", label: "Soft" },
    { id: "round", label: "Round" },
  ],
  mode: [
    { id: "light", label: "Light" },
    { id: "dark", label: "Dark" },
  ],
  kit: [
    { id: "tokens", label: "Reads the tokens" },
    { id: "copy", label: "Copies the values" },
  ],
} as const;

const CONTROL: Record<Corners, string> = { square: "none", soft: "md", round: "pill" };
const SURFACE: Record<Corners, string> = { square: "none", soft: "lg", round: "xl" };

export function overrides(d: Pick<Decisions, "action" | "corners">): Overrides {
  return {
    "color.action.background": { light: `{color.${d.action}.600}`, dark: `{color.${d.action}.300}` },
    "color.action.background-hover": { light: `{color.${d.action}.700}`, dark: `{color.${d.action}.200}` },
    "radius.control": `{radius.${CONTROL[d.corners]}}`,
    "radius.surface": `{radius.${SURFACE[d.corners]}}`,
  };
}

export function decisions(values: Readonly<Record<string, string>>): Decisions {
  return {
    action: (values.action as Action) ?? START.action,
    corners: (values.corners as Corners) ?? START.corners,
    mode: (values.mode as Mode) ?? START.mode,
    kit: (values.kit as KitSource) ?? START.kit,
  };
}

export const ROWS = [
  "button.primary.background",
  "seat.selected.background",
  "button.primary.text",
  "screen.background",
  "button.radius",
  "field.radius",
  "seat.radius",
  "card.radius",
] as const;

export const CSS_ROWS = ["button.primary.background", "button.primary.text", "button.radius", "seat.selected.background", "screen.background"] as const;

export const KIT_VARS = ["button.primary.background", "button.radius", "seat.selected.background", "screen.background"] as const;

export interface RowView {
  readonly semantic: string;
  readonly primitive: string;
  readonly value: string;
  readonly type: TokenType;
}

export function row(resolved: Resolved, path: string): RowView {
  const token = resolved.get(path);
  if (!token) throw new Error(`Unknown token ${path}`);
  return {
    semantic: tierOf(token.chain, resolved, "semantic") ?? "",
    primitive: tierOf(token.chain, resolved, "primitive") ?? "",
    value: token.value,
    type: token.type,
  };
}

export function toolName(path: string): string {
  return path.replaceAll(".", "/");
}

export function componentPaths(resolved: Resolved): string[] {
  return [...resolved.values()].filter((t) => t.tier === "component").map((t) => t.path);
}
