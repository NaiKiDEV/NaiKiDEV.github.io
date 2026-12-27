import type { Overrides } from "../kit/resolve.ts";
import { BOX_OFFICE, type TokenSet } from "../kit/tokens.ts";

export type Level = "patch" | "minor" | "major";

export interface Release {
  readonly kind: string;
  readonly large: string;
  readonly small: string;
  readonly colour: string;
  readonly wrap: string;
  readonly policy: string;
}

export interface Control {
  readonly name: keyof Release;
  readonly label: string;
  readonly options: readonly { id: string; label: string }[];
}

export const CURRENT = [3, 4, 1] as const;

export const START: Release = {
  kind: "deprecate",
  large: "add",
  small: "keep",
  colour: "600",
  wrap: "fixed",
  policy: "minor",
};

export const CONTROLS: readonly Control[] = [
  {
    name: "kind",
    label: "Kind property",
    options: [
      { id: "keep", label: "Keep" },
      { id: "deprecate", label: "Deprecate" },
      { id: "rename", label: "Rename" },
    ],
  },
  {
    name: "large",
    label: "Large size",
    options: [
      { id: "none", label: "Leave out" },
      { id: "add", label: "Add" },
    ],
  },
  {
    name: "small",
    label: "Small size",
    options: [
      { id: "keep", label: "Keep" },
      { id: "remove", label: "Remove" },
    ],
  },
  {
    name: "colour",
    label: "Action colour",
    options: [
      { id: "600", label: "Red 600" },
      { id: "700", label: "Red 700" },
    ],
  },
  {
    name: "wrap",
    label: "Wrapping bug",
    options: [
      { id: "open", label: "Open" },
      { id: "fixed", label: "Fixed" },
    ],
  },
];

export const POLICY: Control = {
  name: "policy",
  label: "Changed token value",
  options: [
    { id: "patch", label: "Patch" },
    { id: "minor", label: "Minor" },
    { id: "major", label: "Major" },
  ],
};

export const LEVEL_LABEL: Readonly<Record<Level, string>> = { patch: "Patch", minor: "Minor", major: "Major" };

const RANK: Readonly<Record<Level, number>> = { patch: 1, minor: 2, major: 3 };

function asLevel(value: string): Level {
  return value === "patch" || value === "major" ? value : "minor";
}

export function release(values: Readonly<Record<string, string>>): Release {
  return { ...START, ...values } as Release;
}

export function levelOf(name: keyof Release, r: Release): Level | null {
  switch (name) {
    case "kind":
      return r.kind === "rename" ? "major" : r.kind === "deprecate" ? "minor" : null;
    case "large":
      return r.large === "add" ? "minor" : null;
    case "small":
      return r.small === "remove" ? "major" : null;
    case "colour":
      return r.colour === "700" ? asLevel(r.policy) : null;
    case "wrap":
      return r.wrap === "fixed" ? "patch" : null;
    default:
      return null;
  }
}

export function bump(r: Release): Level | null {
  let top: Level | null = null;
  for (const c of CONTROLS) {
    const l = levelOf(c.name, r);
    if (l && (!top || RANK[l] > RANK[top])) top = l;
  }
  return top;
}

export function version(parts: readonly number[]): string {
  return parts.join(".");
}

export function nextVersion(r: Release): string | null {
  return digits(r).map((d) => d.text).join(".") || null;
}

export const LANES: readonly { id: Level; label: string }[] = [
  { id: "major", label: "Major" },
  { id: "minor", label: "Minor" },
  { id: "patch", label: "Patch" },
];

export interface Digit {
  readonly text: string;
  readonly role: "kept" | "raised" | "reset";
}

export function digits(r: Release): Digit[] {
  const top = LANES.findIndex((lane) => lane.id === bump(r));
  if (top < 0) return [];
  return CURRENT.map((n, i) => (i < top ? { text: String(n), role: "kept" } : i === top ? { text: String(n + 1), role: "raised" } : { text: "0", role: "reset" }));
}

export const CURRENT_VERSION = version(CURRENT);

export const NEXT_MAJOR = version([CURRENT[0] + 1, 0, 0]);

export interface ApiRow {
  readonly name: string;
  readonly values: string;
  readonly fallback: string;
  readonly deprecated: boolean;
}

export const API_SLOTS = 4;

export function api(r: Release): ApiRow[] {
  const rows: ApiRow[] = [];
  const kinds = "primary, secondary";
  if (r.kind !== "rename") rows.push({ name: "kind", values: kinds, fallback: "primary", deprecated: r.kind === "deprecate" });
  if (r.kind !== "keep") rows.push({ name: "variant", values: kinds, fallback: "primary", deprecated: false });
  const sizes = [r.small === "remove" ? null : "small", "medium", r.large === "add" ? "large" : null].filter(Boolean).join(", ");
  rows.push({ name: "size", values: sizes, fallback: "medium", deprecated: false });
  rows.push({ name: "disabled", values: "true, false", fallback: "false", deprecated: false });
  return rows;
}

export interface Entry {
  readonly category: string;
  readonly text: string;
}

export const LOG_SLOTS = 6;

export function changelog(r: Release): Entry[] {
  const out: Entry[] = [];
  if (r.large === "add") out.push({ category: "Added", text: "A large size." });
  if (r.kind === "deprecate") out.push({ category: "Added", text: "The variant property, with the same values as kind." });
  if (r.kind === "rename") out.push({ category: "Changed", text: "The kind property is renamed to variant." });
  if (r.colour === "700") out.push({ category: "Changed", text: "The action colour is red 700 instead of red 600." });
  if (r.kind === "deprecate") out.push({ category: "Deprecated", text: `The kind property. Use variant; kind is removed in ${NEXT_MAJOR}.` });
  if (r.small === "remove") out.push({ category: "Removed", text: "The small size. Use medium." });
  if (r.wrap === "fixed") out.push({ category: "Fixed", text: "Long labels no longer wrap onto a second line." });
  return out;
}

export interface Example {
  readonly label: string;
  readonly variant: "primary" | "secondary";
  readonly size: "small" | "medium" | "large";
}

export function examples(r: Release): Example[] {
  const out: Example[] = [
    { label: "Book seats", variant: "primary", size: "medium" },
    { label: "Cancel", variant: "secondary", size: "medium" },
  ];
  if (r.small !== "remove") out.push({ label: "Hold", variant: "secondary", size: "small" });
  if (r.large === "add") out.push({ label: "Pay 90.00", variant: "primary", size: "large" });
  return out;
}

export const TOKENS: TokenSet = {
  ...BOX_OFFICE,
  primitive: { ...BOX_OFFICE.primitive, "color.red.800": { type: "color", value: "#6f1612" } },
};

export function overrides(r: Release): Overrides {
  if (r.colour !== "700") return {};
  return {
    "color.action.background": { light: "{color.red.700}", dark: "{color.red.300}" },
    "color.action.background-hover": { light: "{color.red.800}", dark: "{color.red.200}" },
  };
}
