import { easeInOut, easeOut, linear, span } from "../../../shaders/motion.ts";
import { inside, type Box, type Sheet } from "../../../shaders/sheet.ts";
import { compose, gridOf, indexOf, ordinal, placeOf } from "../../layout.ts";
import { drawTexture, idRows, inset, legend, mixBox, part, pickFrame, rules, sizeRows, square, texelRow, title, type Draw, type Scene } from "../kit.ts";

interface Frames {
  readonly whole: Box;
  readonly texture: Box;
  readonly own: Box;
  readonly zoom: Box;
}

function frames(d: Draw): Frames {
  const { area } = d;
  const gap = d.phone ? 14 : 34;
  const side = Math.min(area.h, (area.w - gap) * 0.545);
  const whole = { x: area.x, y: area.y, w: side, h: side };
  const cols = d.dispatch[0] * d.size[0];
  const rows = d.dispatch[1] * d.size[1];
  const [tw, th] = [d.scene.compute!.texture[0], d.scene.compute!.texture[1]];
  const right = Math.min(area.w - side - gap, d.phone ? area.h : area.h - 58);
  return {
    whole,
    texture: { x: whole.x, y: whole.y, w: (Math.min(tw, cols) / cols) * side, h: (Math.min(th, rows) / rows) * side },
    own: part(whole, d.dispatch[0], d.dispatch[1], d.group[0], d.group[1]),
    zoom: { x: area.x + side + gap, y: area.y, w: right, h: right },
  };
}

function plot(box: Box, d: Draw): Box {
  const side = Math.min(box.h - 42, d.phone ? 160 : 232);
  return { x: box.x + 22, y: box.y + 20, w: side, h: side };
}

export function dispatchScene(): Scene {
  return {
    detail: "Start order",
    place: "aside",
    picture: (d) => {
      const p = plot(d.aside, d);
      const x = p.x + p.w + (d.phone ? 16 : 24);
      return square({ x, y: p.y, w: d.aside.x + d.aside.w - x, h: p.h });
    },
    enter(m) {
      m.go("runs", 1, 1500, { from: 0, ease: linear });
      m.go("zoom", 1, 600, { from: 0, delay: 1300, ease: easeInOut });
    },
    picked: (m) => m.go("zoom", 1, 420, { from: 0, ease: easeInOut }),
    frame(pass, d) {
      const f = frames(d);
      const runs = d.motion.get("runs", 1);
      const [tw, th] = d.scene.compute!.texture;
      const groups = d.tool.rank ? { tile: [d.size[0], d.size[1]] as const, across: d.dispatch[0], revealed: runs * (d.count + 8), fresh: 8, grid: false } : {};
      drawTexture(pass, d, f.texture, "result", groups, { x: 0, y: 0, w: Math.min(tw, d.dispatch[0] * d.size[0]), h: Math.min(th, d.dispatch[1] * d.size[1]) });
      const t = d.motion.get("zoom", 1);
      if (t > 0) drawTexture(pass, d, mixBox(f.own, f.zoom, t), "result", {}, { x: d.group[0] * d.size[0], y: d.group[1] * d.size[1], w: d.size[0], h: d.size[1] });
    },
    paint(sheet, d) {
      const f = frames(d);
      const t = d.motion.get("zoom", 1);
      const zoom = mixBox(f.own, f.zoom, t);
      const [tw, th] = d.scene.compute!.texture;
      title(sheet, f.whole.x, 0, "Dispatch", `${d.dispatch[0]} x ${d.dispatch[1]} workgroups`, f.whole.w);
      title(sheet, f.zoom.x, 0, `Workgroup ${d.group[0]}, ${d.group[1]}`, d.phone ? "" : `${d.size[0]} x ${d.size[1]} invocations`, f.zoom.w);
      const right = f.texture.x + f.texture.w;
      const bottom = f.texture.y + f.texture.h;
      const wide = f.whole.x + f.whole.w - right;
      const tall = f.whole.y + f.whole.h - bottom;
      if (wide > 0.5) sheet.hatch({ x: right, y: f.whole.y, w: wide, h: f.whole.h }, "coral", 0.8, 5);
      if (tall > 0.5) sheet.hatch({ x: f.whole.x, y: bottom, w: f.whole.w - wide, h: tall }, "coral", 0.8, 5);
      rules(sheet, f.whole, d.dispatch[0], d.dispatch[1], "bg", 0.9);
      sheet.frame(f.whole, { tone: d.focus.has("workgroups") ? "cyan" : "line-strong" });
      if (d.focus.has("workgroups")) rules(sheet, f.whole, d.dispatch[0], d.dispatch[1], "cyan", 0.9);

      const joint = { tone: "text", alpha: 0.45 * t } as const;
      sheet.line([[f.own.x + f.own.w, f.own.y], [zoom.x, zoom.y]], joint);
      sheet.line([[f.own.x + f.own.w, f.own.y + f.own.h], [zoom.x, zoom.y + zoom.h]], joint);
      sheet.frame(f.own, { tone: "bg", width: 3.5, alpha: 0.7 });
      sheet.frame(f.own, { tone: "text", width: 1.75 });
      if (t <= 0) return;
      const cell = zoom.w / d.size[0];
      rules(sheet, zoom, d.size[0], d.size[1], "bg", 0.8);
      for (let y = 0; y < d.size[1]; y++) {
        for (let x = 0; x < d.size[0]; x++) {
          const id = compose(d.group, [x, y, 0], d.size);
          if (id[0] >= tw || id[1] >= th) sheet.hatch(inset(part(zoom, d.size[0], d.size[1], x, y), 1), "coral", 0.8, 6);
        }
      }
      sheet.frame(zoom, { tone: "text", width: 1.5 });
      const settled = span(t, 0.8, 1);
      if (settled > 0) {
        if (cell >= 26) {
          const at = part(zoom, d.size[0], d.size[1], d.local[0], d.local[1]);
          const text = `${d.local[0]}, ${d.local[1]}`;
          const w = sheet.measure(text, 11, true) + 6;
          sheet.block({ x: at.x + (at.w - w) / 2, y: at.y + at.h / 2 - 8, w, h: 16 }, "bg", 0.9 * settled);
          sheet.text(text, at.x + at.w / 2, at.y + at.h / 2 + 0.5, { mono: true, align: "center", base: "middle", alpha: settled });
        }
        pickFrame(sheet, part(zoom, d.size[0], d.size[1], d.local[0], d.local[1]));
      }
      if (!d.phone) sums(sheet, d, f.zoom.x, f.zoom.y + f.zoom.h + 24);
      legend(sheet, d, [
        { mark: "hatch", tone: "coral", text: d.phone ? "returns early" : "outside the texture, returns early" },
        { mark: "frame", tone: "cyan", text: "picked invocation" },
      ]);
    },
    aside(sheet, box, d) {
      const p = plot(box, d);
      title(sheet, box.x, box.y, "Start order", d.phone ? "" : "of this run", p.w);
      sheet.frame(p, { tone: "line" });
      sheet.line([[p.x, p.y], [p.x + p.w, p.y + p.h]], { tone: "line-strong", dash: [2, 3] });
      const spot = (rank: number, i: number): [number, number] => [p.x + ((rank - 0.5) / d.count) * p.w, p.y + ((i + 0.5) / d.count) * p.h];
      const rank = d.live ? d.read!.rank : null;
      if (rank) {
        const shown = d.motion.get("runs", 1) * d.count;
        const own = indexOf(d.group, d.dispatch);
        for (let i = 0; i < d.count; i++) {
          if (rank[i]! > shown) continue;
          const [x, y] = spot(rank[i]!, i);
          sheet.dot(x, y, 1.7, "text", 0.9);
        }
        if (rank[own]! <= shown) {
          const [x, y] = spot(rank[own]!, own);
          sheet.line([[x, p.y + p.h], [x, y], [p.x, y]], { tone: "text", alpha: 0.5 });
          sheet.ring(x, y, 4.5, { tone: "text", width: 1.6 });
        }
      }
      sheet.text("started first to last", p.x, p.y + p.h + 15, { tone: "muted" });
      sheet.ctx.save();
      sheet.ctx.translate(box.x + 11, p.y + p.h);
      sheet.ctx.rotate(-Math.PI / 2);
      sheet.text("workgroup, row by row", 0, 0, { tone: "muted" });
      sheet.ctx.restore();
      const s = this.picture(d);
      title(sheet, s.x, box.y, "Drawn result");
      sheet.frame(s, { tone: "line" });
    },
    moves: true,
    hit(d, x, y) {
      const f = frames(d);
      if (inside(f.zoom, x, y)) {
        const c = Math.floor(((x - f.zoom.x) / f.zoom.w) * d.size[0]);
        const r = Math.floor(((y - f.zoom.y) / f.zoom.h) * d.size[1]);
        return compose(d.group, [c, r, 0], d.size);
      }
      if (!inside(f.whole, x, y)) return null;
      const g = gridOf(d.dispatch).of(Math.floor(((x - f.whole.x) / f.whole.w) * d.dispatch[0]), Math.floor(((y - f.whole.y) / f.whole.h) * d.dispatch[1]));
      return g ? compose(g, d.local, d.size) : null;
    },
    asideHit(d, box, x, y) {
      const p = plot(box, d);
      if (!inside(p, x, y)) return null;
      return compose(placeOf(Math.floor(((y - p.y) / p.h) * d.count), d.dispatch), d.local, d.size);
    },
    rows(d) {
      const rank = d.read?.rank?.[indexOf(d.group, d.dispatch)];
      return [...sizeRows(d), ...idRows(d), { label: "started", text: rank ? `${ordinal(rank).padStart(6)} of ${d.count}` : "" }, texelRow(d)];
    },
    label: (d) => `Dispatch of ${d.dispatch[0]} by ${d.dispatch[1]} workgroups filled in the order they started, next to one workgroup of ${d.size[0]} by ${d.size[1]} invocations`,
  };
}

function sums(sheet: Sheet, d: Draw, x: number, y: number): void {
  const cells = ["workgroup id", "size", "local id", "global id"];
  const w = [80, 58, 58, 60];
  let at = x + 16;
  const xs = w.map((v) => {
    const start = at;
    at += v + 14;
    return start;
  });
  ["x", "y"].forEach((c, k) => sheet.text(c, x, y + 16 + k * 15, { mono: true, tone: "muted" }));
  cells.forEach((c, i) => sheet.text(c, xs[i]!, y, { tone: "muted" }));
  const shown = easeOut(span(d.motion.get("zoom", 1), 0.7, 1));
  const tone = d.focus.has("ids") ? "cyan" : "text";
  [0, 1].forEach((k) => {
    const line = y + 16 + k * 15;
    const values = [d.group[k]!, d.size[k]!, d.local[k]!, d.sel[k]!];
    const signs = ["*", "+", "=", ""];
    values.forEach((v, i) => {
      sheet.text(String(v), xs[i]!, line, { mono: true, tone: i === 3 ? "cyan" : tone, alpha: shown });
      if (signs[i]) sheet.text(signs[i]!, xs[i + 1]! - 14, line, { mono: true, tone: "muted", alpha: shown });
    });
  });
}
