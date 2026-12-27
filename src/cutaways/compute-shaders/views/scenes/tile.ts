import { easeInOut, linear, span } from "../../../shaders/motion.ts";
import { inside, type Box, type Sheet } from "../../../shaders/sheet.ts";
import { compose, readCosts, tileShape, type TileShape } from "../../layout.ts";
import { Pixmap, css, drawTexture, idRows, legend, memoryRow, mixBox, part, pickFrame, shade, sizeRows, texelRow, title, type Draw, type Scene } from "../kit.ts";
import { groupMap, mapFrame, mapHit } from "../map.ts";

const NONE: TileShape = { cols: 16, rows: 16, border: 0, span: 1 };

interface Frames {
  readonly image: Box;
  readonly tile: Box;
  readonly out: Box;
  readonly around: number;
}

function shapeOf(d: Draw): TileShape {
  const v = d.read?.plan?.vars[0];
  return (v && tileShape(v.dims, d.size)) || NONE;
}

function frames(d: Draw): Frames {
  const gap = d.phone ? 12 : 26;
  const side = Math.min((d.area.w - gap * 2) / 3, d.area.h - 24);
  const at = (i: number): Box => ({ x: d.area.x + i * (side + gap), y: d.area.y, w: side, h: side });
  return { image: at(0), tile: at(1), out: at(2), around: 12 };
}

function source(d: Draw, f: Frames): Box {
  return { x: d.group[0] * d.size[0] - f.around, y: d.group[1] * d.size[1] - f.around, w: d.size[0] + f.around * 2, h: d.size[1] + f.around * 2 };
}

function costs(sheet: Sheet, box: Box, d: Draw, s: TileShape): void {
  const c = readCosts(s, d.size);
  const pitch = d.phone ? 4.5 : 8;
  const cols = [
    [d.phone ? "reads, no tile" : "straight from the image", c.direct],
    [d.phone ? "two passes" : "in two passes", c.passes],
    ["with the tile", c.tile],
  ] as const;
  const w = (box.w - 24) / 3;
  if (!d.phone) title(sheet, box.x, box.y, "Image reads per output texel");
  cols.forEach(([name, n], i) => {
    const x = box.x + i * (w + 12);
    const y = box.y + (d.phone ? 0 : 26);
    sheet.text(Number.isInteger(n) ? String(n) : n.toFixed(1), x, y + 10, { mono: true, size: 13 });
    sheet.text(name, x + (d.phone ? 28 : 34), y + 10, { tone: "muted" });
    const across = i === 0 ? s.span * 2 : s.span;
    for (let k = 0; k < Math.ceil(n); k++) {
      const part = Math.min(1, n - k);
      sheet.dot(x + (k % across) * pitch + pitch / 2, y + 22 + Math.floor(k / across) * pitch, (pitch / 2 - 0.8) * Math.sqrt(part), "sand");
    }
  });
}

export function tileScene(): Scene {
  const map = new Pixmap();
  return {
    detail: "Result",
    place: "aside",
    moves: true,
    picture: (d) => mapFrame(d.aside, d.phone ? Infinity : 236),
    enter(m) {
      m.go("load", 1, 1500, { from: 0, ease: linear });
      m.go("window", 1, 500, { from: 0, delay: 1700, ease: easeInOut });
      m.go("out", 1, 450, { from: 0, delay: 2300 });
    },
    picked(m) {
      m.go("window", 1, 320, { from: 0.4 });
    },
    frame(pass, d) {
      const f = frames(d);
      drawTexture(pass, d, f.image, "image", {}, source(d, f));
      if (d.motion.get("out", 1) > 0) drawTexture(pass, d, f.out, "result", {}, { x: d.group[0] * d.size[0], y: d.group[1] * d.size[1], w: d.size[0], h: d.size[1] });
    },
    paint(sheet, d) {
      const f = frames(d);
      const s = shapeOf(d);
      const v = d.read?.plan?.vars[0];
      const view = d.size[0] + f.around * 2;
      const block = part(f.image, view, view, f.around, f.around, d.size[0], d.size[1]);
      const taken = part(f.image, view, view, f.around - s.border, f.around - s.border, s.cols, s.rows);
      title(sheet, f.image.x, 0, "Image", "in GPU memory", f.image.w);
      title(sheet, f.tile.x, 0, "Tile", "in workgroup memory", f.tile.w);
      title(sheet, f.out.x, 0, "Output", `${d.size[0]} x ${d.size[1]} texels`, f.out.w);
      sheet.frame(f.image, { tone: "line-strong" });
      const edge = { tone: "bg", width: 3.5, alpha: 0.75 } as const;
      sheet.frame(taken, edge);
      sheet.frame(taken, { tone: "text", width: 1.5, dash: [4, 3] });
      sheet.frame(block, edge);
      sheet.frame(block, { tone: "text", width: 1.75 });

      const load = d.motion.get("load", 1);
      const steps = d.read?.steps(d.group) ?? [];
      const inTile = part(f.tile, s.cols, s.rows, s.border, s.border, d.size[0], d.size[1]);
      if (v && steps.length && d.live && v.dims.length > 1) {
        const cols = v.dims[v.dims.length - 1]!;
        const rounds = Math.ceil(v.count / d.lanes);
        map.fill([d.read, d.group.join()], cols, Math.ceil(v.count / cols), (i) => shade(v, d.read!.value(v, steps[0]!.base, i), 1));
        for (let r = 0; r < rounds; r++) {
          const t = easeInOut(span(load, r / rounds, (r + 0.85) / rounds));
          if (t <= 0) continue;
          const to = mixBox(taken, f.tile, t);
          const from = r * d.lanes;
          const end = Math.min(v.count, from + d.lanes);
          sheet.ctx.save();
          sheet.ctx.beginPath();
          for (let i = from; i < end; i = Math.floor(i / cols) * cols + cols) {
            const stop = Math.min(end, Math.floor(i / cols) * cols + cols);
            const b = part(to, cols, v.count / cols, i % cols, Math.floor(i / cols), stop - i, 1);
            sheet.ctx.rect(b.x, b.y, b.w, b.h);
          }
          sheet.ctx.clip();
          map.draw(sheet, to);
          sheet.ctx.restore();
        }
      }
      const loaded = span(load, 0.9, 1);
      sheet.frame(f.tile, { tone: d.focus.has("memory") ? "cyan" : "line-strong", width: d.focus.has("memory") ? 1.75 : 1 });
      if (loaded > 0 && s.border) {
        const [t, b] = [f.tile, inTile];
        for (const strip of [
          { ...t, h: b.y - t.y },
          { x: t.x, y: b.y + b.h, w: t.w, h: t.y + t.h - b.y - b.h },
          { x: t.x, y: b.y, w: b.x - t.x, h: b.h },
          { x: b.x + b.w, y: b.y, w: t.x + t.w - b.x - b.w, h: b.h },
        ]) sheet.hatch(strip, "bg", 0.55 * loaded, 5);
        sheet.frame(inTile, edge);
        sheet.frame(inTile, { tone: "text", width: 1.75, alpha: loaded });
      }
      sheet.frame(f.out, { tone: "text", width: 1.75, alpha: d.motion.get("out", 1) });
      const grown = d.motion.get("window", 1);
      const cell = part(f.tile, s.cols, s.rows, s.border + d.local[0], s.border + d.local[1]);
      const window = part(f.tile, s.cols, s.rows, d.local[0], d.local[1], s.span, s.span);
      const target = part(f.out, d.size[0], d.size[1], d.local[0], d.local[1]);
      if (grown > 0) {
        const w = mixBox(cell, window, grown);
        const t = d.motion.get("out", 1);
        sheet.line([[w.x + w.w, w.y], [target.x, target.y]], { tone: "cyan", alpha: 0.6 * t });
        sheet.line([[w.x + w.w, w.y + w.h], [target.x, target.y + target.h]], { tone: "cyan", alpha: 0.6 * t });
        pickFrame(sheet, w);
        sheet.block({ x: cell.x + 1, y: cell.y + 1, w: cell.w - 2, h: cell.h - 2 }, "cyan", 0.55);
        if (t > 0) pickFrame(sheet, target);
      }
      costs(sheet, { x: d.area.x, y: f.image.y + f.image.h + (d.phone ? 7 : 26), w: d.area.w, h: 80 }, d, s);
      legend(sheet, d, [
        { mark: "frame", tone: "text", text: d.phone ? "block" : "block the workgroup writes" },
        { mark: "hatch", tone: "muted", text: d.phone ? "border" : "border, loaded by neighbours too" },
        { mark: "frame", tone: "cyan", text: d.phone ? "read by one" : "read by the picked invocation" },
      ]);
    },
    aside(sheet, box, d) {
      const f = this.picture(d);
      groupMap(sheet, d, f, "Drawn result", d.phone ? "" : `${d.dispatch[0] * d.dispatch[1]} workgroups`);
      const x = f.x + f.w + 20;
      const side = Math.min(78, box.x + box.w - x - 34, (f.h - 40) / 2);
      if (!d.read || side < 30) return;
      const v = d.read.plan?.vars[0];
      const s = shapeOf(d);
      const steps = d.read.steps(d.group);
      const at = (s.border + d.local[1]) * s.cols + s.border + d.local[0];
      const [w] = d.read.texture;
      const o = (d.sel[1] * w + d.sel[0]) * 4;
      const swatches = [
        ["Texel in the tile", v && steps.length && v.width >= 3 ? d.read.value(v, steps[0]!.base, at) : null],
        ["Mean of the window", [0, 1, 2].map((k) => (d.read!.texels[o + k] ?? 0) / 255)],
      ] as const;
      swatches.forEach(([name, color], i) => {
        const y = f.y + i * (side + 34);
        title(sheet, x, y - 20 + (i ? 4 : 0), name);
        const b = { x, y: y + (i ? 4 : 0), w: side, h: side };
        if (color) sheet.paint(css(color), b);
        sheet.frame(b, { tone: "line-strong" });
      });
    },
    asideHit: (d, box, x, y) => mapHit(d, mapFrame(box, d.phone ? Infinity : 236), x, y),
    hit(d, x, y) {
      const f = frames(d);
      const s = shapeOf(d);
      const local = (b: Box, cols: number, rows: number, off: number): readonly [number, number] => [Math.floor(((x - b.x) / b.w) * cols) - off, Math.floor(((y - b.y) / b.h) * rows) - off];
      const inTile = inside(f.tile, x, y) ? local(f.tile, s.cols, s.rows, s.border) : inside(f.out, x, y) ? local(f.out, d.size[0], d.size[1], 0) : null;
      if (inTile) return compose(d.group, [Math.max(0, Math.min(d.size[0] - 1, inTile[0])), Math.max(0, Math.min(d.size[1] - 1, inTile[1])), 0], d.size);
      if (!inside(f.image, x, y)) return null;
      const src = source(d, f);
      return [Math.max(0, Math.floor(src.x + ((x - f.image.x) / f.image.w) * src.w)), Math.max(0, Math.floor(src.y + ((y - f.image.y) / f.image.h) * src.h)), 0];
    },
    rows(d) {
      const s = shapeOf(d);
      const v = d.read?.plan?.vars[0];
      return [
        ...sizeRows(d).slice(0, 2),
        ...idRows(d),
        { label: "tile size", text: v ? `${String(s.cols).padStart(6)}${String(s.rows).padStart(6)}` : "" },
        { label: "window", text: `${String(s.span).padStart(6)}${String(s.span).padStart(6)}` },
        ...memoryRow(d, (s.border + d.local[1]) * s.cols + s.border + d.local[0]),
        texelRow(d),
      ];
    },
    label: (d) => `Workgroup ${d.group[0]}, ${d.group[1]} loads a tile of ${shapeOf(d).cols} by ${shapeOf(d).rows} texels, and each invocation averages ${shapeOf(d).span} by ${shapeOf(d).span} of them`,
  };
}

