import type { Tone } from "./tones.ts";

export interface Palette {
  readonly bg: string;
  readonly surface: string;
  readonly text: string;
  readonly muted: string;
  readonly line: string;
  readonly strong: string;
  readonly point: string;
  readonly error: string;
  readonly added: string;
  readonly tones: Readonly<Record<Tone, string>>;
  readonly sans: string;
  readonly mono: string;
}

const TONE_VARS: Readonly<Record<Tone, readonly [string, string]>> = {
  chart: ["--text", "#ece8df"],
  file: ["--teal", "#7fd1c7"],
  file2: ["--blue", "#9ecbff"],
  set: ["--accent", "#ffb23e"],
  object: ["--violet", "#c3b2f2"],
  helper: ["--rose", "#eaa6d4"],
  text: ["--muted", "#9da1a6"],
};

export function rgba(hex: string, a: number): string {
  const n = parseInt(hex.replace("#", ""), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export function palette(): Palette {
  const style = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string): string => style.getPropertyValue(name).trim() || fallback;
  const tones = Object.fromEntries(Object.entries(TONE_VARS).map(([k, [name, fallback]]) => [k, read(name, fallback)])) as Record<Tone, string>;
  return {
    bg: read("--bg", "#121416"),
    surface: read("--surface", "#181b1e"),
    text: read("--text", "#ece8df"),
    muted: read("--muted", "#9da1a6"),
    line: read("--line", "#2a2e33"),
    strong: read("--line-strong", "#464c53"),
    point: read("--sand", "#d8c3a0"),
    error: read("--error", "#f28b82"),
    added: read("--ok", "#8fd19e"),
    tones,
    sans: read("--sans", "system-ui, sans-serif"),
    mono: read("--mono", "ui-monospace, monospace"),
  };
}
