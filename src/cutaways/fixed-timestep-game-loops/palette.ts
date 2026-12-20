export interface Palette {
  readonly bg: string;
  readonly text: string;
  readonly muted: string;
  readonly line: string;
  readonly lineStrong: string;
  readonly grid: string;
  readonly accent: string;
  readonly sand: string;
  readonly coral: string;
  readonly cyan: string;
  readonly sans: string;
  readonly mono: string;
}

function read(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

export function rgba(hex: string, a: number): string {
  const n = parseInt(hex.replace("#", ""), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export function palette(): Palette {
  const text = read("--text", "#ece8df");
  return {
    bg: read("--bg", "#121416"),
    text,
    muted: read("--muted", "#9da1a6"),
    line: read("--line", "#2a2e33"),
    lineStrong: read("--line-strong", "#464c53"),
    grid: rgba(text, 0.045),
    accent: read("--accent", "#ffb23e"),
    sand: read("--sand", "#d8c3a0"),
    coral: read("--coral", "#f5a088"),
    cyan: read("--cyan", "#4fd0ea"),
    sans: read("--sans", "system-ui, sans-serif"),
    mono: read("--mono", "ui-monospace, monospace"),
  };
}
