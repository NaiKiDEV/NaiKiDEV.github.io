export interface Palette {
  readonly bg: string;
  readonly text: string;
  readonly muted: string;
  readonly line: string;
  readonly lineStrong: string;
  readonly cached: string;
  readonly made: string;
  readonly changed: string;
  readonly copied: string;
  readonly mount: string;
  readonly error: string;
  readonly pointed: string;
  readonly sans: string;
  readonly mono: string;
}

function read(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

const known = new Map<string, string>();

export function rgba(hex: string, a: number): string {
  const id = `${hex}${a}`;
  const seen = known.get(id);
  if (seen) return seen;
  const n = parseInt(hex.replace("#", ""), 16);
  const value = `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  if (known.size > 400) known.clear();
  known.set(id, value);
  return value;
}

export function palette(): Palette {
  return {
    bg: read("--bg", "#121416"),
    text: read("--text", "#ece8df"),
    muted: read("--muted", "#9da1a6"),
    line: read("--line", "#2a2e33"),
    lineStrong: read("--line-strong", "#464c53"),
    cached: read("--ok", "#8fd19e"),
    made: read("--accent", "#ffb23e"),
    changed: read("--rose", "#eaa6d4"),
    copied: read("--blue", "#9ecbff"),
    mount: read("--teal", "#7fd1c7"),
    error: read("--error", "#f28b82"),
    pointed: read("--sand", "#d8c3a0"),
    sans: read("--sans", "system-ui, sans-serif"),
    mono: read("--mono", "ui-monospace, monospace"),
  };
}
