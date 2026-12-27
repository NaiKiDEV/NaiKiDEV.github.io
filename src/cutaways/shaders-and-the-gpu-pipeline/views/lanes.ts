import type { PipelineExtra } from "../../shaders/pipeline/view.ts";
import type { Row } from "../../shaders/readout.ts";
import type { Box, Sheet } from "../../shaders/sheet.ts";
import type { Lane, WaveRead } from "../../shaders/waves.ts";
import { count, plural } from "../../shaders/text.ts";

function drawSide(sheet: Sheet, box: Box, size: number, lanes: readonly Lane[], side: number): void {
  const quads = Math.max(1, Math.ceil(size / 4));
  const across = Math.min(quads, box.w < 150 ? 4 : 8);
  const down = Math.ceil(quads / across);
  const gap = 5;
  const cell = Math.floor(Math.min((box.w - gap * (across - 1)) / across, (box.h - gap * (down - 1)) / down) / 2);
  const by = new Map(lanes.map((l) => [l.lane, l]));
  const tone = side === 1 ? "blue" : "sand";
  for (let i = 0; i < size; i++) {
    const q = i >> 2;
    const x = box.x + (q % across) * (cell * 2 + gap) + (i & 1) * cell;
    const y = box.y + Math.floor(q / across) * (cell * 2 + gap) + ((i >> 1) & 1) * cell;
    const b = { x: x + 0.5, y: y + 0.5, w: cell - 1, h: cell - 1 };
    const lane = by.get(i);
    if (lane?.side === side) sheet.block(b, tone, 0.95);
    else {
      sheet.frame(b, { tone: "line-strong" });
      if (!lane) sheet.dot(b.x + b.w / 2, b.y + b.h / 2, 1, "muted", 0.8);
    }
  }
}

const SHOWN = 4;

export function nearestMixed(read: WaveRead, to: readonly [number, number]): readonly [number, number] | null {
  const sides = new Map<number, [number, number]>();
  for (let i = 0; i < read.width * read.height; i++) {
    const { key, mask, side } = read.at(i % read.width, Math.floor(i / read.width));
    if (mask !== 3 || !side) continue;
    const n = sides.get(key) ?? [0, 0];
    n[side - 1]!++;
    sides.set(key, n);
  }
  let group = 0;
  let least = Infinity;
  for (let i = 0; i < read.width * read.height; i++) {
    const [x, y] = [i % read.width, Math.floor(i / read.width)];
    const far = (x - to[0]) ** 2 + (y - to[1]) ** 2;
    if (far >= least || Math.min(...(sides.get(read.at(x, y).key) ?? [0])) < SHOWN) continue;
    least = far;
    group = read.at(x, y).key;
  }
  const own = read.lanes(group);
  const mean = (pick: (l: Lane) => number): number => own.reduce((n, l) => n + pick(l), 0) / own.length;
  const [mx, my] = [mean((l) => l.x), mean((l) => l.y)];
  const middle = own.sort((a, b) => Math.hypot(a.x - mx, a.y - my) - Math.hypot(b.x - mx, b.y - my))[0];
  return middle ? [middle.x, middle.y] : null;
}

export function lanesExtra(read: WaveRead, pick: readonly [number, number], narrow: boolean): PipelineExtra {
  const at = read.at(pick[0], pick[1]);
  const lanes = read.lanes(at.key);
  const taken = lanes.filter((l) => l.side === 1).length;
  const rows: Row[] = [];
  if (at.key) {
    rows.push({ label: "if side", text: at.mask & 1 ? `run, ${plural(taken, "lane", "lanes")} on` : "skipped" });
    rows.push({ label: "else side", text: at.mask & 2 ? `run, ${plural(lanes.length - taken, "lane", "lanes")} on` : "skipped" });
    rows.push({ label: "no pixel", text: `${plural(read.size - lanes.length, "lane", "lanes")}${narrow ? "" : ", unused, helpers or covered later"}` });
  }
  return {
    title: "SIMD groups",
    side: `${plural(read.groups, "group", "groups")}, ${count(read.mixed)} run both sides`,
    lead: at.key ? `Pixel ${pick.join(", ")} ran in a group of ${read.size} lanes` : "No fragment at the picked pixel",
    rows,
    paint(sheet, box) {
      if (!at.key) return;
      const h = (box.h - 48) / 2;
      sheet.text("if side", box.x, box.y + 11, { tone: "blue" });
      drawSide(sheet, { x: box.x, y: box.y + 18, w: box.w, h }, read.size, lanes, 1);
      sheet.text("else side", box.x, box.y + h + 35, { tone: "sand" });
      drawSide(sheet, { x: box.x, y: box.y + h + 42, w: box.w, h }, read.size, lanes, 2);
    },
  };
}
