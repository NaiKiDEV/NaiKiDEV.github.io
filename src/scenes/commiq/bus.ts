import type { Mesh } from "three";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { boxAt, cylinderAt, merge } from "./draw";

const BAR = { x0: -3.0, x1: 3.0, y: 1.25, w: 0.16 };
const TAP_Z = -1.15;
const STORES = [
  { name: "payment", x: -1.5 },
  { name: "fulfilment", x: 0.35 },
  { name: "notification", x: 2.2 },
];
const MINI = { w: 1.3, d: 0.8, base: 0.08, rail: 0.34, caseW: 0.5, caseH: 0.5, cube: 0.13 };
const LAMPS = 13;
const WAVE_SPEED = 5.5;

interface Tap {
  x: number;
  cube: Mesh;
  lamp: { pulse(strength?: number): void };
  t: number;
}

function barLampX(i: number): number {
  return BAR.x0 + 0.15 + (i * (BAR.x1 - BAR.x0 - 0.3)) / (LAMPS - 1);
}

function railStart(x: number): number {
  return x - MINI.w / 2 + 0.1;
}

function caseX(x: number): number {
  return x + MINI.w / 2 - MINI.caseW / 2 - 0.06;
}

function buildMiniStores(kit: Kit): void {
  const parts = STORES.flatMap((s) => [
    boxAt(MINI.w, MINI.base, MINI.d, s.x, 0, TAP_Z),
    boxAt(MINI.w - MINI.caseW - 0.2, 0.04, 0.2, s.x - MINI.caseW / 2 - 0.02, MINI.rail - 0.04, TAP_Z),
    boxAt(0.08, MINI.rail - 0.04 - MINI.base, 0.12, railStart(s.x) + 0.1, MINI.base, TAP_Z),
  ]);
  kit.solid(merge(parts), { tone: 0.5 });
  kit.solid(merge(STORES.map((s) => boxAt(MINI.caseW, MINI.caseH, MINI.caseW, caseX(s.x), MINI.base, TAP_Z))), { glass: true, tone: 0.8 });
  kit.solid(
    merge(STORES.flatMap((s) => [boxAt(0.36, 0.08, 0.36, caseX(s.x), MINI.base + 0.04, TAP_Z), boxAt(0.22, 0.08, 0.22, caseX(s.x), MINI.base + 0.14, TAP_Z)])),
    { tone: 0.78 },
  );
}

function buildTap(kit: Kit, x: number): Tap {
  const cube = kit.box([MINI.cube, MINI.cube, MINI.cube], { tone: 0.86 });
  cube.visible = false;
  return { x, cube, lamp: kit.indicator([caseX(x), MINI.base + MINI.caseH + 0.02, TAP_Z], { size: 0.08 }), t: 1 };
}

function moveCube(tap: Tap, dt: number): void {
  if (tap.t >= 1) return;
  tap.t = Math.min(tap.t + dt / 1.1, 1);
  const x0 = railStart(tap.x) + 0.1;
  const x1 = caseX(tap.x) - MINI.caseW / 2 + 0.05;
  tap.cube.visible = tap.t < 1;
  tap.cube.position.set(x0 + (x1 - x0) * tap.t, MINI.rail + 0.02, TAP_Z);
  if (tap.t === 1) tap.lamp.pulse(1);
}

function build(kit: Kit): CustomBuild {
  const len = BAR.x1 - BAR.x0;
  const mid = (BAR.x0 + BAR.x1) / 2;
  kit.solid(
    merge([
      boxAt(len, BAR.w, BAR.w, mid, BAR.y - BAR.w / 2, 0),
      ...[BAR.x0 + 0.3, mid, BAR.x1 - 0.3].map((x) => boxAt(0.1, BAR.y - BAR.w / 2, 0.1, x, 0, 0)),
      ...[BAR.x0 + 0.3, mid, BAR.x1 - 0.3].map((x) => boxAt(0.4, 0.05, 0.4, x, 0, 0)),
    ]),
    { tone: 0.64 },
  );
  kit.solid(
    merge([
      ...STORES.map((s) => boxAt(0.06, 0.06, Math.abs(TAP_Z), railStart(s.x), BAR.y - 0.03, TAP_Z / 2)),
      ...STORES.map((s) => cylinderAt(0.03, BAR.y - MINI.rail - 0.1, railStart(s.x), MINI.rail + 0.1, TAP_Z, 8)),
    ]),
    { tone: 0.62 },
  );
  buildMiniStores(kit);
  const taps = STORES.map((s) => buildTap(kit, s.x));
  STORES.forEach((s) => kit.inside(s.name, [caseX(s.x), MINI.base + MINI.caseH, TAP_Z + MINI.caseW / 2]));
  const lamps = Array.from({ length: LAMPS }, (_, i) => kit.indicator([barLampX(i), BAR.y + 0.01, 0], { size: 0.05 }));
  const waves: number[] = [];

  kit.onArrive((flowId) => {
    if (flowId !== "bus-out") return;
    waves.push(BAR.x0);
  });
  kit.onDepart((flowId) => {
    if (flowId !== "bus-in") return;
    lamps[0].pulse(1);
  });

  function advance(from: number, to: number): void {
    lamps.forEach((lamp, i) => {
      const x = barLampX(i);
      if (x > from && x <= to) lamp.pulse(1);
    });
    for (const tap of taps) {
      const x = railStart(tap.x);
      if (x <= from || x > to) continue;
      tap.lamp.pulse(0.7);
      if (tap.t >= 1 && Math.random() < 0.6) tap.t = 0;
    }
  }

  kit.animate((dt) => {
    for (let i = waves.length - 1; i >= 0; i--) {
      const next = waves[i] + WAVE_SPEED * dt;
      advance(waves[i], next);
      if (next > BAR.x1) waves.splice(i, 1);
      else waves[i] = next;
    }
    for (const tap of taps) moveCube(tap, dt);
  });
  return { top: BAR.y + 0.1 };
}

export const busShape: PieceShape = { kind: "custom", build };

export const BUS_PORTS = {
  inlet: [BAR.x0 + 0.05, BAR.y + 0.12, 0.05],
  outlet: [BAR.x0 + 0.05, BAR.y - 0.12, 0.08],
  tap: [railStart(STORES[0].x), MINI.rail + 0.15, TAP_Z],
} as const satisfies Record<string, Vec3>;
