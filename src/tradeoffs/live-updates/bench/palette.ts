import type { OptionId } from "../model/run.ts";

export const OPTION_COLOR: Readonly<Record<OptionId, string>> = {
  short: "#9ecbff",
  long: "#7fd1c7",
  sse: "#c3b2f2",
  ws: "#eaa6d4",
};

export const INK = "#ece8df";
export const MUTED = "#9da1a6";
export const LINE = "#2a2e33";
export const LINE_STRONG = "#464c53";
export const ERROR = "#f28b82";
export const ACCENT = "#ffb23e";
export const GROUND = "#121416";
export const MONO = '"IBM Plex Mono", ui-monospace, "Cascadia Mono", monospace';
