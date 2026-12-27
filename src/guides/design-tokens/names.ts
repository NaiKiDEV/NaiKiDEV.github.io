import { aliasOf, resolve, type Resolved } from "../kit/resolve.ts";
import { BOX_OFFICE, type Mode } from "../kit/tokens.ts";

export type Role = "component" | "variant" | "property" | "state";

export interface Segment {
  readonly text: string;
  readonly role: Role;
  readonly before: string;
}

export interface Sample {
  readonly id: string;
  readonly label: string;
  readonly path: string;
  readonly segments: readonly Segment[];
}

const seg = (text: string, role: Role, before = "."): Segment => ({ text, role, before });

export const SAMPLES: readonly Sample[] = [
  {
    id: "button",
    label: "Primary button",
    path: "button.primary.background",
    segments: [seg("button", "component", ""), seg("primary", "variant"), seg("background", "property")],
  },
  {
    id: "hover",
    label: "Hovered button",
    path: "button.primary.background-hover",
    segments: [seg("button", "component", ""), seg("primary", "variant"), seg("background", "property"), seg("hover", "state", "-")],
  },
  {
    id: "held",
    label: "Held seat",
    path: "seat.held.background",
    segments: [seg("seat", "component", ""), seg("held", "state"), seg("background", "property")],
  },
  {
    id: "radius",
    label: "Button corners",
    path: "button.radius",
    segments: [seg("button", "component", ""), seg("radius", "property")],
  },
];

for (const s of SAMPLES) {
  const joined = s.segments.map((x) => x.before + x.text).join("");
  if (joined !== s.path) throw new Error(`Segments of ${s.path} spell ${joined}`);
  if (!BOX_OFFICE.component[s.path]) throw new Error(`Unknown token ${s.path}`);
}

export const CHOICES = {
  token: SAMPLES.map((s) => ({ id: s.id, label: s.label })),
  mode: [
    { id: "light", label: "Light" },
    { id: "dark", label: "Dark" },
  ],
} as const;

export const START = { token: "hover", mode: "light" as Mode };

export type Platform = "file" | "css" | "tool" | "android";

export const PLATFORMS: readonly { id: Platform; label: string }[] = [
  { id: "file", label: "Token file" },
  { id: "css", label: "CSS custom property" },
  { id: "tool", label: "Design tool variable" },
  { id: "android", label: "Android resource" },
];

export interface Piece {
  readonly text: string;
  readonly role: Role | null;
}

export interface Row {
  readonly platform: Platform;
  readonly where: string;
  readonly name: readonly Piece[];
  readonly value: string;
  readonly swatch: Swatch | null;
}

export interface Swatch {
  readonly kind: "colour" | "radius";
  readonly value: string;
}

export function swatchStyle(swatch: Swatch | null): string {
  if (!swatch) return "";
  return swatch.kind === "colour" ? `background:${swatch.value}` : `border-top-left-radius:${swatch.value}`;
}

function pieces(sample: Sample, lead: string, join: (before: string) => string): Piece[] {
  const out: Piece[] = lead ? [{ text: lead, role: null }] : [];
  for (const { text, role, before } of sample.segments) {
    if (before) out.push({ text: join(before), role: null });
    out.push({ text, role });
  }
  return out;
}

export interface View {
  readonly type: string;
  readonly rows: readonly Row[];
}

const MODES: Readonly<Record<Mode, Resolved>> = {
  light: resolve(BOX_OFFICE, { mode: "light" }),
  dark: resolve(BOX_OFFICE, { mode: "dark" }),
};

function android(value: string, type: string): string {
  if (type === "color") return `#FF${value.replace("#", "").toUpperCase()}`;
  return value.replace(/px$/, "dp");
}

export function view(id: string, mode: Mode): View {
  const sample = SAMPLES.find((s) => s.id === id) ?? SAMPLES[0];
  const def = BOX_OFFICE.component[sample.path];
  const rawValue = typeof def.value === "string" ? def.value : def.value[mode];
  const target = aliasOf(rawValue) ?? rawValue;
  const now = MODES[mode].get(sample.path);
  const light = MODES.light.get(sample.path);
  const value = now?.value ?? "";
  const differs = mode === "dark" && value !== light?.value;
  const colour = def.type === "color";
  const swatch: Swatch = { kind: colour ? "colour" : "radius", value };
  const folder = differs ? "values-night" : "values";
  return {
    type: def.type,
    rows: [
      { platform: "file", where: "components.tokens.json", name: pieces(sample, "", (before) => before), value: rawValue, swatch: null },
      { platform: "css", where: differs ? '[data-mode="dark"]' : ":root", name: pieces(sample, "--", () => "-"), value, swatch },
      { platform: "tool", where: mode === "dark" ? "Dark mode" : "Light mode", name: pieces(sample, "", (before) => before.replace(".", "/")), value: target.replaceAll(".", "/"), swatch },
      { platform: "android", where: `${folder}/${colour ? "colors" : "dimens"}.xml`, name: pieces(sample, "", () => "_"), value: android(value, def.type), swatch },
    ],
  };
}
