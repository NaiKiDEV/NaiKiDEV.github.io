
import { ExtrudeGeometry, Path, Shape, type BufferGeometry } from "three";
import type { CustomBuild, Kit, PieceShape } from "../../scene/types";
import { boxAt, merge, rectXY } from "./draw";

const W = 3.2;
const H = 1.9;
const D = 2.2;
const FRAME = 0.12;
const MARGIN = 0.05;
const GAP = 0.05;
const SLOT_GAP = 0.02;
const MIN_SLOT = 0.14;
const PROUD = 0.03;
const MODULE_DEPTH = 0.7;

const ROWS: readonly (readonly [string, number][])[] = [
  [["docker", 29], ["whiteboard", 25]],
  [["boards", 18], ["mock-server", 16], ["ssh", 15]],
  [["k8s", 12], ["browser", 11], ["db", 10], ["ws", 10], ["http", 9]],
  [
    ["terminal", 5], ["notes", 5], ["auto-battler", 4], ["repo-tycoon", 4], ["disk-usage", 4], ["workflow", 3], ["workspace", 3], ["timer", 3],
    ["ssl", 3], ["code-playground", 3], ["ports", 2], ["process", 2], ["registers", 2], ["settings", 2], ["env", 1], ["app", 1],
  ],
];
const LABELLED = new Set(["docker", "whiteboard", "boards", "mock-server", "ssh", "k8s", "browser", "db"]);
const ROUTES: Record<string, readonly string[]> = {
  ipc: ["terminal", "workspace"],
  bounds: ["browser"],
  "mcp-in": ["mock-server"],
  "mcp-whiteboard": ["whiteboard"],
  "mcp-boards": ["boards"],
};

function cabinet(): BufferGeometry {
  const s = new Shape();
  s.moveTo(-W / 2, 0);
  s.lineTo(W / 2, 0);
  s.lineTo(W / 2, H);
  s.lineTo(-W / 2, H);
  s.lineTo(-W / 2, 0);
  const hole = new Path();
  hole.moveTo(-W / 2 + FRAME, FRAME);
  hole.lineTo(-W / 2 + FRAME, H - FRAME);
  hole.lineTo(W / 2 - FRAME, H - FRAME);
  hole.lineTo(W / 2 - FRAME, FRAME);
  hole.lineTo(-W / 2 + FRAME, FRAME);
  s.holes.push(hole);
  const frame = new ExtrudeGeometry(s, { depth: D, bevelEnabled: false }).translate(0, 0, -D / 2);
  return merge([frame, boxAt(W - FRAME * 2, H - FRAME * 2, 0.06, 0, FRAME, -D / 2 + 0.03)]);
}

interface Slot {
  name: string;
  row: number;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

function layoutSlots(): Slot[] {
  const inner = W - FRAME * 2 - MARGIN * 2;
  const fits = (unit: number): boolean => ROWS.every((row) => row.reduce((sum, [, n]) => sum + Math.max(n * unit, MIN_SLOT), 0) <= inner + 1e-6);
  let unit = inner / Math.max(...ROWS.map((row) => row.reduce((sum, [, n]) => sum + n, 0)));
  while (!fits(unit)) unit *= 0.99;
  const rowH = (H - FRAME * 2 - GAP * (ROWS.length + 1)) / ROWS.length;
  const slots: Slot[] = [];
  ROWS.forEach((row, r) => {
    const y1 = H - FRAME - GAP - r * (rowH + GAP);
    let x = -W / 2 + FRAME + MARGIN;
    for (const [name, n] of row) {
      const w = Math.max(n * unit, MIN_SLOT);
      slots.push({ name, row: r, x0: x, x1: x + w - SLOT_GAP, y0: y1 - rowH, y1 });
      x += w;
    }
  });
  return slots;
}

const SLOTS = layoutSlots();

function build(kit: Kit): CustomBuild {
  kit.solid(cabinet(), { tone: 0.26 });
  const slots = SLOTS;
  const front = D / 2 + PROUD;
  const depth = MODULE_DEPTH;
  kit.solid(merge(slots.map((s) => boxAt(s.x1 - s.x0, s.y1 - s.y0, depth, (s.x0 + s.x1) / 2, s.y0, front - depth / 2))), { tone: 0.7, noEdges: true });
  const faces: number[] = [];
  for (const s of slots) faces.push(...rectXY(s.x0, s.y0, s.x1, s.y1, front + 0.001));
  kit.lines(faces, { opacity: 0.9 });

  const handles: number[] = [];
  for (const s of slots) {
    const w = s.x1 - s.x0;
    if (w < 0.3) continue;
    const cx = (s.x0 + s.x1) / 2;
    const y = s.y0 + 0.07;
    handles.push(cx - w * 0.2, y, front + 0.002, cx + w * 0.2, y, front + 0.002);
  }
  kit.lines(handles, { opacity: 0.6 });

  const bus: number[] = [];
  const back = -D / 2 + 0.07;
  const moduleBack = front - depth;
  bus.push(0, FRAME + 0.05, back, 0, H - FRAME - 0.05, back);
  for (let r = 0; r < ROWS.length; r++) {
    const row = slots.filter((s) => s.row === r);
    const cy = (row[0].y0 + row[0].y1) / 2;
    const centres = row.map((s) => (s.x0 + s.x1) / 2);
    bus.push(Math.min(0, centres[0]), cy, back, Math.max(0, centres[centres.length - 1]), cy, back);
    for (const cx of centres) bus.push(cx, cy, moduleBack, cx, cy, back);
  }
  kit.lines(bus, { inner: true, opacity: 0.8 });

  const lamps = new Map<string, { pulse(strength?: number): void }>();
  for (const s of slots) {
    const w = s.x1 - s.x0;
    const x = w < 0.2 ? (s.x0 + s.x1) / 2 : s.x0 + 0.08;
    lamps.set(s.name, kit.indicator([x, s.y1 - 0.085, front + 0.004], { size: Math.min(0.05, w * 0.4) }));
    if (LABELLED.has(s.name)) kit.inside(s.name, [(s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2, front]);
  }
  kit.onArrive((flowId) => {
    const domains = ROUTES[flowId];
    if (!domains) return;
    lamps.get(domains[Math.floor(Math.random() * domains.length)])?.pulse();
  });
  return { top: H };
}

export const mainShape: PieceShape = { kind: "custom", build };
export const RACK = { w: W, h: H, d: D };

export function slotX(name: string): number {
  const slot = SLOTS.find((s) => s.name === name);
  if (!slot) throw new Error(`commiq-editor: the rack has no "${name}" slot`);
  return (slot.x0 + slot.x1) / 2;
}
