import { count, plural } from "../../shaders/text.ts";
import type { PipelineExtra } from "../../shaders/pipeline/view.ts";
import type { Box, Sheet } from "../../shaders/sheet.ts";
import type { TextureView } from "../../shaders/texture-view.ts";

export interface GroupFacts {
  readonly texel: readonly [number, number];
  readonly size: readonly [number, number];
  readonly group: readonly [number, number, number];
  readonly dispatch: readonly [number, number, number];
  readonly rank: number;
  readonly texture: () => GPUTextureView | null;
  readonly textures: TextureView;
  readonly dpr: number;
}

export function groupExtra(f: GroupFacts): PipelineExtra {
  const [gx, gy] = [Math.floor(f.texel[0] / f.group[0]), Math.floor(f.texel[1] / f.group[1])];
  const local = [f.texel[0] - gx * f.group[0], f.texel[1] - gy * f.group[1]] as const;
  const total = f.dispatch[0] * f.dispatch[1] * f.dispatch[2];
  const edge = 2;
  const area = (box: Box): { source: Box; unit: number } => {
    const unit = Math.min(box.w / (f.group[0] + edge * 2), box.h / (f.group[1] + edge * 2));
    const w = box.w / unit;
    const h = box.h / unit;
    return { unit, source: { x: (gx + 0.5) * f.group[0] - w / 2, y: (gy + 0.5) * f.group[1] - h / 2, w, h } };
  };
  return {
    title: "Compute shader",
    side: `${f.dispatch.join(" x ")} workgroups of ${f.group.join(" x ")}`,
    lead: `${plural(total * f.group[0] * f.group[1] * f.group[2], "invocation", "invocations")}, one per texel of the texture`,
    rows: [
      { label: "workgroup", text: `${gx} ${gy} 0` },
      { label: "local", text: `${local.join(" ")} 0` },
      { label: "global", text: `${f.texel.join(" ")} 0`, tone: "pick" },
      { label: "started", text: f.rank ? `${count(f.rank)} of ${count(total)}, in this run` : "-" },
    ],
    draw(pass, box) {
      const view = f.texture();
      if (view) f.textures.draw(pass, box, view, { size: f.size, dpr: f.dpr }, area({ ...box, w: box.w / f.dpr, h: box.h / f.dpr }).source);
    },
    paint(sheet: Sheet, box: Box) {
      const { source, unit } = area(box);
      const x = box.x + (gx * f.group[0] - source.x) * unit;
      const y = box.y + (gy * f.group[1] - source.y) * unit;
      const w = f.group[0] * unit;
      const h = f.group[1] * unit;
      for (const b of [
        { x: box.x, y: box.y, w: box.w, h: y - box.y },
        { x: box.x, y: y + h, w: box.w, h: box.y + box.h - y - h },
        { x: box.x, y, w: x - box.x, h },
        { x: x + w, y, w: box.x + box.w - x - w, h },
      ])
        sheet.block(b, "bg", 0.68);
      for (let i = 1; i < f.group[0]; i++) sheet.line([[sheet.crisp(x + i * unit), y], [sheet.crisp(x + i * unit), y + h]], { tone: "bg", alpha: 0.7 });
      for (let j = 1; j < f.group[1]; j++) sheet.line([[x, sheet.crisp(y + j * unit)], [x + w, sheet.crisp(y + j * unit)]], { tone: "bg", alpha: 0.7 });
      sheet.frame({ x, y, w, h }, { tone: "cyan", width: 2 });
      const cell = { x: x + local[0] * unit, y: y + local[1] * unit, w: unit, h: unit };
      sheet.frame(cell, { tone: "bg", width: 4 });
      sheet.frame(cell, { tone: "cyan", width: 2 });
      sheet.frame(box, { tone: "line-strong" });
    },
  };
}
