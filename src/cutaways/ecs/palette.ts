export interface Palette {
  readonly bg: string;
  readonly text: string;
  readonly textWash: string;
  readonly muted: string;
  readonly line: string;
  readonly lineStrong: string;
  readonly grid: string;
  readonly accent: string;
  readonly blue: string;
  readonly violet: string;
  readonly coral: string;
  readonly coralWash: string;
  readonly sand: string;
  readonly lime: string;
  readonly cyan: string;
  readonly cyanWash: string;
  readonly cell: string;
  readonly cellStrong: string;
  readonly visit: string;
  readonly skip: string;
}

function read(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

function rgba(hex: string, a: number): string {
  const n = parseInt(hex.replace("#", ""), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export function palette(): Palette {
  const text = read("--text", "#ece8df");
  const coral = read("--coral", "#f5a088");
  const cyan = read("--cyan", "#4fd0ea");
  return {
    bg: read("--bg", "#121416"),
    text,
    textWash: rgba(text, 0.26),
    muted: read("--muted", "#9da1a6"),
    line: read("--line", "#2a2e33"),
    lineStrong: read("--line-strong", "#464c53"),
    grid: rgba(text, 0.045),
    accent: read("--accent", "#ffb23e"),
    blue: read("--blue", "#9ecbff"),
    violet: read("--violet", "#c3b2f2"),
    coral,
    coralWash: rgba(coral, 0.32),
    sand: read("--sand", "#d8c3a0"),
    lime: read("--lime", "#d3df8d"),
    cyan,
    cyanWash: rgba(cyan, 0.16),
    cell: rgba(text, 0.13),
    cellStrong: rgba(text, 0.24),
    visit: rgba(text, 0.62),
    skip: rgba(text, 0.36),
  };
}
