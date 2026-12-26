export interface Palette {
  readonly bg: string;
  readonly text: string;
  readonly muted: string;
  readonly line: string;
  readonly lineStrong: string;
  readonly moved: string;
  readonly cyan: string;
  readonly sans: string;
  readonly mono: string;
  readonly nodes: Readonly<Record<string, string>>;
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
  return {
    bg: read("--bg", "#121416"),
    text: read("--text", "#ece8df"),
    muted: read("--muted", "#9da1a6"),
    line: read("--line", "#2a2e33"),
    lineStrong: read("--line-strong", "#464c53"),
    moved: read("--accent", "#ffb23e"),
    cyan: read("--cyan", "#4fd0ea"),
    sans: read("--sans", "system-ui, sans-serif"),
    mono: read("--mono", "ui-monospace, monospace"),
    nodes: {
      A: read("--blue", "#9ecbff"),
      B: read("--lime", "#d3df8d"),
      C: read("--violet", "#c3b2f2"),
      D: read("--sand", "#d8c3a0"),
      E: read("--teal", "#7fd1c7"),
      F: read("--rose", "#eaa6d4"),
      G: read("--coral", "#f5a088"),
    },
  };
}
