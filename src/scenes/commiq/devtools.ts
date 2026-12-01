import { Euler, Group, Matrix4, Quaternion, Vector3 } from "three";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { boxAt, cylinderAt, liveLines, merge, rectXY } from "./draw";
import { run } from "./layout";

const BOARD = { w: 3.1, h: 1.95, t: 0.1, y: 1.55, tilt: -0.5, yaw: 0.3, back: -0.1 };
const FACE = BOARD.t / 2 + 0.006;
const TIMELINE = { x0: -1.38, x1: 1.38, lanes: [0.32, 0.52, 0.72], scroll: 0.32, tick: 0.07 };
const NODES: readonly (readonly [number, number])[] = [
  [-1.15, -0.42],
  [-0.55, -0.2],
  [-0.55, -0.66],
  [0.05, -0.08],
  [0.05, -0.36],
  [0.05, -0.7],
  [0.65, -0.24],
  [0.65, -0.56],
  [1.2, -0.38],
];
const LINKS: readonly (readonly [number, number])[] = [
  [0, 1],
  [0, 2],
  [1, 3],
  [1, 4],
  [2, 5],
  [4, 6],
  [5, 7],
  [6, 8],
];
export const CHAIN = [0, 1, 4, 6, 8];
const NODE = { w: 0.24, h: 0.14 };
const MAX_TICKS = 40;
const HOP = 0.22;

const placement = new Matrix4().compose(
  new Vector3(0, BOARD.y, BOARD.back),
  new Quaternion().setFromEuler(new Euler(BOARD.tilt, BOARD.yaw, 0, "YXZ")),
  new Vector3(1, 1, 1),
);

function onBoard(x: number, y: number, z = FACE): Vec3 {
  const p = new Vector3(x, y, z).applyMatrix4(placement);
  return [p.x, p.y, p.z];
}

function buildBoard(kit: Kit, board: Group): void {
  board.add(kit.box([BOARD.w, BOARD.h, BOARD.t], { at: [0, -BOARD.h / 2, 0], tone: 0.24 }));
  const lines: number[] = [...rectXY(TIMELINE.x0, 0.14, TIMELINE.x1, 0.86, FACE), ...rectXY(TIMELINE.x0, -0.86, TIMELINE.x1, -0.0, FACE)];
  for (const y of TIMELINE.lanes) lines.push(TIMELINE.x0 + 0.05, y, FACE, TIMELINE.x1 - 0.05, y, FACE);
  for (const [a, b] of LINKS) {
    const [ax, ay] = NODES[a];
    const [bx, by] = NODES[b];
    const midX = (ax + bx) / 2;
    lines.push(ax + NODE.w / 2, ay, FACE, midX, ay, FACE, midX, ay, FACE, midX, by, FACE, midX, by, FACE, bx - NODE.w / 2, by, FACE);
  }
  board.add(kit.lines(lines, { opacity: 0.55 }));
  board.add(kit.solid(merge(NODES.map(([x, y]) => boxAt(NODE.w, NODE.h, 0.04, x, y - NODE.h / 2, BOARD.t / 2))), { tone: 0.72 }));
}

function build(kit: Kit): CustomBuild {
  kit.solid(merge([boxAt(1.5, 0.08, 1.0, 0, 0, -0.2), cylinderAt(0.07, BOARD.y - 0.3, 0, 0.08, -0.12, 16)]), { tone: 0.4 });
  const board = new Group();
  board.matrixAutoUpdate = false;
  board.matrix.copy(placement);
  kit.group.add(board);
  buildBoard(kit, board);
  const tickLines = liveLines(kit, MAX_TICKS * 2, 0.95);
  board.add(tickLines.object);
  const nodeLamps = NODES.map(([x, y]) => kit.indicator(onBoard(x, y, FACE + 0.04), { size: 0.07 }));
  const inlet = kit.indicator(onBoard(TIMELINE.x0 - 0.05, 0.86), { size: 0.06 });
  kit.inside("timeline", onBoard(0, 0.86));
  kit.inside("causality graph", onBoard(-1.15, -0.2));

  const ticks: { x: number; y: number; tall: boolean }[] = [];
  const walk: number[] = [];
  let walkT = 1;
  const points: number[] = [];

  function startWalk(): void {
    walk.length = 0;
    let at = 0;
    walk.push(at);
    for (;;) {
      const next = LINKS.filter(([a]) => a === at).map(([, b]) => b);
      if (next.length === 0) break;
      at = next[Math.floor(Math.random() * next.length)];
      walk.push(at);
    }
    walkT = 0;
  }

  kit.onArrive((flowId) => {
    if (flowId !== "stream-devtools") return;
    inlet.pulse(0.8);
    if (ticks.length < MAX_TICKS) ticks.push({ x: TIMELINE.x1 - 0.06, y: TIMELINE.lanes[Math.floor(Math.random() * 3)], tall: Math.random() < 0.3 });
    if (run.chain < 0 && walkT > walk.length * HOP) startWalk();
  });

  kit.animate((dt) => {
    points.length = 0;
    for (let i = ticks.length - 1; i >= 0; i--) {
      const t = ticks[i];
      t.x -= TIMELINE.scroll * dt;
      if (t.x < TIMELINE.x0 + 0.06) {
        ticks.splice(i, 1);
        continue;
      }
      const h = t.tall ? TIMELINE.tick * 1.6 : TIMELINE.tick;
      points.push(t.x, t.y - h, FACE, t.x, t.y + h, FACE);
    }
    tickLines.set(points);
    if (run.chain >= 0) {
      CHAIN.forEach((node, i) => {
        if (i <= run.chain) nodeLamps[node].pulse(0.9);
      });
      return;
    }
    const before = Math.floor(walkT / HOP);
    walkT += dt;
    const after = Math.floor(walkT / HOP);
    if (after !== before && after < walk.length) nodeLamps[walk[after]].pulse(1);
  });
  return { top: BOARD.y + 0.2 };
}

export const devtoolsShape: PieceShape = { kind: "custom", build };

export const DEVTOOLS_PORTS = {
  inlet: onBoard(TIMELINE.x0 - 0.12, 0.7, FACE + 0.05),
  chainEnd: onBoard(NODES[CHAIN[CHAIN.length - 1]][0], NODES[CHAIN[CHAIN.length - 1]][1], FACE + 0.06),
} as const;
