import { easeInOut } from "../../../shaders/motion.ts";
import type { Gpu } from "../../../shaders/gpu.ts";
import { checker, mipChain, type Scene as GpuScene } from "../../../shaders/scene.ts";
import type { Box, Sheet } from "../../../shaders/sheet.ts";
import { TextureView } from "../../../shaders/texture-view.ts";
import { footprint, nearestSlot } from "../../patch.ts";
import { drawView, foot, legend, markPick, spot, title, type Draw, type Scene } from "../kit.ts";
import type { Slot } from "../readback.ts";

const SHOWN = 6;

interface Print {
  readonly level: number;
  readonly points: readonly (readonly [number, number])[];
  readonly window: Box;
}

export function levelsScene(gpu: Gpu, scene: GpuScene): Scene {
  let textures: TextureView | null = null;
  let tiles: HTMLCanvasElement[] | null = null;
  const image = scene.image;
  const view = image.createView();
  const size = [image.width, image.height] as const;

  function rowOf(d: Draw): number {
    const bottom = d.plan.target[1] - 1;
    const pick = d.pick?.[1] ?? bottom;
    return Math.round(bottom + (pick - bottom) * d.motion.get("scan", 1));
  }

  function slotAt(d: Draw, row: number): Slot | null {
    const r = d.read?.region;
    if (!r || !d.pick) return null;
    const x = d.pick[0] - r.region.x;
    return x >= 0 && x < r.region.w ? nearestSlot(r.cells[row * r.region.w + x] ?? null, d.scene.cull, d.scene.depth) : null;
  }

  function printOf(d: Draw): Print | null {
    const s = d.live ? slotAt(d, rowOf(d)) : null;
    const at = d.read?.region?.varyings.findIndex((v) => v.name === "uv") ?? -1;
    if (!s || !s.lod || at < 0) return null;
    const points = footprint(s.values[at]!, s.dx[at]!, s.dy[at]!).map(([u, v]) => [u * size[0], v * size[1]] as const);
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    const wide = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    const w = Math.max(6, wide * 2.6);
    const cx = s.values[at]![0]! * size[0];
    const cy = s.values[at]![1]! * size[1];
    return { level: Math.max(0, s.lod[0]), points, window: { x: cx - w / 2, y: cy - w / 2, w, h: w } };
  }

  function paintTexture(sheet: Sheet, b: Box, level: number, window: Box): void {
    tiles ??= mipChain(checker()).slice(0, SHOWN).map((l) => {
      const canvas = document.createElement("canvas");
      canvas.width = l.width;
      canvas.height = l.height;
      canvas.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(l.pixels), l.width, l.height), 0, 0);
      return canvas;
    });
    const c = sheet.ctx;
    const scale = b.w / window.w;
    c.save();
    c.beginPath();
    c.rect(b.x, b.y, b.w, b.h);
    c.clip();
    c.imageSmoothingEnabled = false;
    for (let y = Math.floor(window.y / size[1]); y * size[1] < window.y + window.h; y++) {
      for (let x = Math.floor(window.x / size[0]); x * size[0] < window.x + window.w; x++) {
        c.drawImage(tiles[level]!, b.x + (x * size[0] - window.x) * scale, b.y + (y * size[1] - window.y) * scale, size[0] * scale, size[1] * scale);
      }
    }
    c.restore();
  }

  function cells(box: Box, phone: boolean): Box[] {
    const across = phone ? 3 : 2;
    const down = SHOWN / across;
    const gap = 14;
    const w = Math.min((box.w - gap * (across - 1)) / across, box.h / down - 24);
    const step = phone ? (box.w + gap) / across : w + gap;
    return Array.from({ length: SHOWN }, (_, i) => ({ x: box.x + (i % across) * step, y: box.y + Math.floor(i / across) * (box.h / down) + 4, w, h: w }));
  }

  function weight(level: number, k: number): number {
    return Math.max(0, 1 - Math.abs(level - k));
  }

  function panels(sheet: Sheet, box: Box, d: Draw, phone: boolean): void {
    const print = printOf(d);
    cells(box, phone).forEach((b, k) => {
      const share = print ? weight(print.level, k) : 0;
      if (phone && print) paintTexture(sheet, b, k, print.window);
      sheet.frame(b, { tone: "line-strong" });
      if (share > 0.02) sheet.frame({ x: b.x - 2, y: b.y - 2, w: b.w + 4, h: b.h + 4 }, { tone: "cyan", width: 1 + share * 1.8, alpha: 0.35 + 0.65 * share });
      sheet.text(`level ${k}`, b.x, b.y + b.h + 16, { tone: share > 0.02 ? "text" : "muted" });
      if (share > 0.02) sheet.text(`${Math.round(share * 100)}%`, b.x + Math.max(b.w, 80), b.y + b.h + 16, { tone: "cyan", mono: true, align: "right" });
      if (!print) return;
      const at = (p: readonly [number, number]): [number, number] => [b.x + ((p[0] - print.window.x) / print.window.w) * b.w, b.y + ((p[1] - print.window.y) / print.window.h) * b.h];
      sheet.clip(b, () => {
        const texel = 2 ** k;
        const px = (texel / print.window.w) * b.w;
        const faint = Math.min(0.55, (px - 1.5) * 0.16);
        if (faint > 0) {
          for (let u = Math.ceil(print.window.x / texel) * texel; u < print.window.x + print.window.w; u += texel) {
            const [x] = at([u, 0]);
            sheet.line([[sheet.crisp(x), b.y], [sheet.crisp(x), b.y + b.h]], { tone: "bg", alpha: faint });
          }
          for (let v = Math.ceil(print.window.y / texel) * texel; v < print.window.y + print.window.h; v += texel) {
            const [, y] = at([0, v]);
            sheet.line([[b.x, sheet.crisp(y)], [b.x + b.w, sheet.crisp(y)]], { tone: "bg", alpha: faint });
          }
        }
        const p = print.points.map(at);
        sheet.line(p, { tone: "bg", width: 3.4, alpha: 0.8 }, true);
        sheet.line(p, { tone: "cyan", width: 1.6 }, true);
      });
    });
  }

  function ruler(sheet: Sheet, d: Draw): void {
    const r = d.read?.region;
    if (!r || !d.live || !d.pick) return;
    const { picture: p } = d.plan;
    const [x] = spot(d, d.pick[0] + 0.5, 0);
    sheet.line([[x, p.y], [x, p.y + p.h]], { tone: "cyan", alpha: 0.6 });
    let before: number | null = null;
    let last = Infinity;
    for (let y = r.region.h - 1; y >= 0; y--) {
      const lod = slotAt(d, y)?.lod?.[1];
      if (lod === undefined) break;
      if (before !== null && Math.floor(lod) > Math.floor(before) && lod >= 0) {
        const [, py] = spot(d, 0, y + 0.5);
        if (last - py > 12) {
          sheet.line([[x - 5, py], [x + 5, py]], { tone: "cyan", width: 1.4 });
          sheet.text(String(Math.floor(lod)), x - 9, py + 4, { mono: true, tone: "cyan", align: "right", back: true });
          last = py;
        }
      }
      before = lod;
    }
  }

  return {
    detail: "Levels",
    plan: { across: 240, side: "wide" },
    region: (d) => ({ x: Math.floor((d.pick?.[0] ?? 0) / 2) * 2, y: 0, w: 2, h: d.plan.target[1] }),
    async prepare() {
      textures ??= await TextureView.create(gpu);
    },
    enter(m) {
      m.set("zoom", 0);
      m.go("scan", 1, 3200, { from: 0, delay: 400, ease: easeInOut });
    },
    frame(pass, d) {
      drawView(pass, d);
      const print = printOf(d);
      if (!textures || !print || !d.plan.side) return;
      textures.begin(null);
      cells(d.plan.side, false).forEach((b, level) => textures!.draw(pass, d.surface.pixels(b), view, { size, level: Math.min(level, image.mipLevelCount - 1), dpr: d.surface.dpr, repeat: true }, print.window));
      textures.flush();
    },
    paint(sheet, d) {
      const { picture: p } = d.plan;
      const split = /textureSampleLevel/.test(d.source);
      title(sheet, 0, split ? "Level from derivatives" : "Render target");
      if (split) {
        sheet.text("Level 0 only", p.x + p.w / 2 + 8, p.y - 11, { size: 12.5 });
        sheet.line([[p.x + p.w / 2, p.y - 16], [p.x + p.w / 2, p.y + p.h]], { tone: "text", alpha: 0.8 });
      }
      ruler(sheet, d);
      if (d.pick) {
        const row = rowOf(d);
        if (row === d.pick[1]) markPick(sheet, d);
        else {
          const [x, y] = spot(d, d.pick[0] + 0.5, row + 0.5);
          sheet.dot(x, y, 5, "bg");
          sheet.dot(x, y, 3.6, "cyan");
        }
      }
      sheet.frame(p, { tone: "line-strong" });
      legend(sheet, 0, foot(d), [{ mark: "line", tone: "cyan", text: "mip level down the column" }]);
      if (!d.plan.side) return;
      title(sheet, d.plan.side.x, "One pixel on the texture");
      panels(sheet, d.plan.side, d, false);
      legend(sheet, d.plan.side.x, foot(d), [{ mark: "frame", tone: "cyan", text: "pixel, or level in use" }]);
    },
    aside: (sheet, box, d) => panels(sheet, { ...box, y: box.y + 4 }, d, true),
    label(d) {
      const print = printOf(d);
      return print ? `A textured floor. The picked pixel covers ${(print.window.w / 2).toFixed(1)} texels and uses mip level ${print.level.toFixed(2)}` : "A textured floor";
    },
  };
}
