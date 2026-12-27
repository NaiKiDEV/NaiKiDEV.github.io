import { startSystem } from "./controller";
import type { SystemDef } from "./types";
import { createView3d } from "./view3d";

export function runSystem<Setup>(root: HTMLElement, def: SystemDef<Setup>): Promise<() => void> {
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  return startSystem(root, def, ({ canvas, tags, insets }) => createView3d({ canvas, drawing: def.drawing, tags, insets, reducedMotion }), reducedMotion);
}
