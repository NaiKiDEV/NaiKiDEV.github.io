import { easeInOut, span } from "../motion.ts";
import { chain, scaling, translation, type Mat4 } from "../matrix.ts";
import type { PageFrame } from "../page.ts";
import { ink } from "../palette.ts";
import type { Ink, Look, Space } from "../pictures.ts";
import type { Box } from "../sheet.ts";
import type { LivePass, PipelineKit } from "./kit.ts";
import { pictureTextures, pictureValues, type PictureLook } from "./picture.ts";

export const DRAW_STAGES = ["input", "vertex", "primitive", "raster", "fragment", "depth", "blend", "target"] as const;

export interface StageDraw {
  readonly box: Box;
  readonly source: Box;
  readonly stage: number;
  readonly t: number;
  readonly dpr: number;
  readonly mark: number;
  readonly line: number;
  readonly triangle: number;
  readonly live?: boolean;
  readonly edges?: number;
  readonly culled?: number;
}

const CLIP: Space = { matrix: scaling(1), origin: "clip" };

export function zoomTo(source: Box, width: number, height: number): Mat4 {
  const sx = width / source.w;
  const sy = height / source.h;
  const cx = ((source.x + source.w / 2) / width) * 2 - 1;
  const cy = 1 - ((source.y + source.h / 2) / height) * 2;
  return chain(scaling(sx, sy, 1), translation(-cx, -cy, 0));
}

function faded(c: Ink, k: number): Ink {
  return [c[0], c[1], c[2], c[3] * k];
}

export function sweep(t: number): number {
  return span(t, 0.12, 1);
}

export function livePasses(stage: number): readonly LivePass[] {
  return stage === 3 ? ["tags"] : stage === 4 ? ["shade"] : stage === 5 ? ["frame", "shade"] : stage === 6 ? ["frame"] : [];
}

export function drawStage(pass: GPURenderPassEncoder, kit: PipelineKit, f: PageFrame, d: StageDraw): void {
  const scene = f.program.scene;
  const full = kit.full;
  if (!full) return;
  const { stage, t, dpr, triangle } = d;
  const live = d.live && t < 1 && kit.live ? kit.live : null;
  const waves = kit.blankWaves;
  const picture = (look: Omit<PictureLook, "dpr" | "triangle">, textures = pictureTextures(full, waves), alpha = 1): void => {
    if (alpha <= 0) return;
    kit.painter.draw(pass, d.box, d.source, pictureValues({ ...look, dpr, triangle, depths: kit.depths }, scene), textures);
  };
  const observer = zoomTo(d.source, f.width, f.height);
  const base: Pick<Look, "from" | "observer" | "cull"> = { from: CLIP, observer, cull: scene.cull };
  const warm = ink("text");
  const marks = (alpha: number, look: Partial<Look> = {}): void => {
    if (!kit.stage || alpha <= 0) return;
    kit.pictures.draw(pass, "points", d.box, { ...base, color: faded(warm, alpha), width: d.mark, ...look });
    if (triangle >= 0) kit.pictures.draw(pass, "points", d.box, { ...base, color: ink("cyan", Math.min(1, alpha * 1.6)), width: d.mark * 2.2, range: [triangle * 3, triangle * 3 + 3], ...look });
  };
  const edges = (alpha: number, grow = 1, culled = d.culled ?? 0.32): void => {
    if (!kit.stage || alpha <= 0) return;
    kit.pictures.draw(pass, "edges", d.box, {
      ...base,
      color: faded(warm, alpha * 0.72),
      back: ink("violet", alpha * 0.6),
      culled: ink("coral", culled * alpha),
      width: d.line,
      grow,
    });
    if (triangle >= 0) kit.pictures.draw(pass, "edges", d.box, { ...base, color: ink("cyan"), back: ink("cyan"), width: d.line * 2, grow, range: [triangle, triangle + 1] });
  };
  const outline = (): void => {
    if (kit.stage && triangle >= 0 && (d.edges ?? 1) > 0) kit.pictures.draw(pass, "edges", d.box, { ...base, color: ink("cyan"), back: ink("cyan"), width: d.line * 1.5, range: [triangle, triangle + 1] });
  };
  if (!kit.stage) {
    picture({ mode: "layers", amount: 1 });
    return;
  }
  if (stage <= 1) {
    const move = stage === 0 ? 0 : easeInOut(t);
    marks(stage === 0 ? t * 0.85 : 0.85, { from: { matrix: f.values.viewProj, origin: "object" }, to: CLIP, t: move });
    return;
  }
  if (stage === 2) {
    marks(0.85 * (1 - 0.6 * t));
    edges(1, easeInOut(span(t, 0, 0.7)), (d.culled ?? 0.32) * (2.5 - 1.5 * span(t, 0.7, 1)));
    return;
  }
  if (stage === 3) {
    picture({ mode: "coverage" }, live ? pictureTextures(full, waves, { tags: live }) : undefined);
    edges(d.edges ?? 0.75, 1, 0.22 * (1 - t));
    return;
  }
  if (stage === 4) {
    picture({ mode: "shaded", under: live ? 1 : 0 }, live ? pictureTextures(full, waves, { shade: live }) : undefined);
    edges((1 - t) * 0.75, 1, 0);
    outline();
    return;
  }
  if (stage === 5) {
    if (live) picture({ mode: "shaded" });
    picture({ mode: "depth" }, live ? pictureTextures(live, waves) : undefined);
    outline();
    return;
  }
  if (stage === 6) {
    if (live && t < 0.12) picture({ mode: "depth" });
    picture({ mode: "layers", amount: 0 }, live ? pictureTextures(live, waves) : undefined);
    outline();
    return;
  }
  picture({ mode: "layers", amount: easeInOut(t) });
  outline();
}
