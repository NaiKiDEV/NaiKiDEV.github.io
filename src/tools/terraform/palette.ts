export interface Palette {
  readonly bg: string;
  readonly text: string;
  readonly muted: string;
  readonly line: string;
  readonly lineStrong: string;
  readonly create: string;
  readonly change: string;
  readonly destroy: string;
  readonly read: string;
  readonly drift: string;
  readonly unknown: string;
  readonly chosen: string;
  readonly sans: string;
  readonly mono: string;
}

function read(name: string, fallback: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

const washes = new Map<string, string[]>();

export function rgba(hex: string, a: number): string {
  const step = Math.round(a * 200);
  let steps = washes.get(hex);
  if (!steps) washes.set(hex, (steps = []));
  const known = steps[step];
  if (known) return known;
  const n = parseInt(hex.replace("#", ""), 16);
  const made = `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${step / 200})`;
  steps[step] = made;
  return made;
}

export function palette(): Palette {
  return {
    bg: read("--bg", "#121416"),
    text: read("--text", "#ece8df"),
    muted: read("--muted", "#9da1a6"),
    line: read("--line", "#2a2e33"),
    lineStrong: read("--line-strong", "#464c53"),
    create: read("--ok", "#8fd19e"),
    change: read("--accent", "#ffb23e"),
    destroy: read("--error", "#f28b82"),
    read: read("--blue", "#9ecbff"),
    drift: read("--rose", "#eaa6d4"),
    unknown: read("--violet", "#c3b2f2"),
    chosen: read("--sand", "#d8c3a0"),
    sans: read("--sans", "system-ui, sans-serif"),
    mono: read("--mono", "ui-monospace, monospace"),
  };
}
