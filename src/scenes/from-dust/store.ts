import type { Mesh } from "three";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { approach, circleXZ, cylinderAt, merge } from "./draw";
import { ledger, ledgerBase, TIER_COUNT } from "./state";

const PLINTH = { r: 1.32, h: 0.12 };
const DRUM = { r: 0.5, h: 1.72 };
const CAP = { r: 0.58, h: 0.1 };
const BAR = { r: 1.0, w: 0.13 };
const BANDS = [0.5, 0.86, 1.22, 1.58];
const FIELDS = ["mass", "counts ×14", "purchased ×14", "darkMatter", "owned upgrades"];

const PORT_ANGLES = {
  actions: -2.6,
  tick: 2.55,
  persist: 2.04,
  rehydrate: 1.74,
  advance: 1.22,
  signals: -0.98,
  read: 0.2,
} as const;

const PORT_HEIGHTS: Record<keyof typeof PORT_ANGLES, number> = {
  actions: 1.15,
  tick: 0.8,
  persist: 0.62,
  rehydrate: 0.42,
  advance: 0.7,
  signals: 1.38,
  read: 1.02,
};

export type StorePort = keyof typeof PORT_ANGLES;

export function storePort(name: StorePort, reach = DRUM.r + 0.02): Vec3 {
  const a = PORT_ANGLES[name];
  return [Math.cos(a) * reach, PORT_HEIGHTS[name], Math.sin(a) * reach];
}

function angleGap(a: number, b: number): number {
  const d = Math.abs(a - b) % (Math.PI * 2);
  return Math.min(d, Math.PI * 2 - d);
}

function barAngles(): number[] {
  const step = (Math.PI * 2) / TIER_COUNT;
  const ports = Object.values(PORT_ANGLES);
  let best = { offset: 0, clearance: -1 };
  for (let k = 0; k < 64; k++) {
    const offset = (k / 64) * step;
    const clearance = Math.min(...Array.from({ length: TIER_COUNT }, (_, i) => Math.min(...ports.map((p) => angleGap(offset + i * step, p)))));
    if (clearance > best.clearance) best = { offset, clearance };
  }
  return Array.from({ length: TIER_COUNT }, (_, i) => best.offset + i * step);
}

function drumMarks(): number[] {
  const out: number[] = [];
  for (const y of BANDS) out.push(...circleXZ(DRUM.r + 0.004, y, 56));
  out.push(...circleXZ(PLINTH.r * 0.86, PLINTH.h + 0.003, 64));
  return out;
}

interface Counter {
  mesh: Mesh;
  bump: number;
  height: number;
  lamp: { pulse(strength?: number): void };
}

function build(kit: Kit): CustomBuild {
  kit.solid(cylinderAt(PLINTH.r, PLINTH.h, 0, 0, 0, 72), { tone: 0.28 });
  kit.solid(cylinderAt(DRUM.r, DRUM.h, 0, PLINTH.h, 0, 56), { tone: 0.6 });
  kit.solid(merge([cylinderAt(CAP.r, CAP.h, 0, PLINTH.h + DRUM.h, 0, 56), cylinderAt(0.16, 0.12, 0, PLINTH.h + DRUM.h + CAP.h, 0, 24)]), { tone: 0.72 });
  kit.lines(drumMarks(), { opacity: 0.5 });
  const top = PLINTH.h + DRUM.h + CAP.h + 0.12;
  const hub = kit.indicator([0, top + 0.01, 0], { size: 0.09 });

  const counters: Counter[] = barAngles().map((a, i) => {
    const mesh = kit.box([BAR.w, 1, BAR.w], { tone: 0.78, at: [Math.cos(a) * BAR.r, PLINTH.h, Math.sin(a) * BAR.r], rotate: [0, -a, 0] });
    const lamp = kit.indicator([Math.cos(a) * (BAR.r + 0.2), PLINTH.h + 0.01, Math.sin(a) * (BAR.r + 0.2)], { size: 0.045 });
    return { mesh, bump: 0, height: ledgerBase[i], lamp };
  });

  FIELDS.forEach((name, i) => kit.inside(name, [0, PLINTH.h + 0.3 + i * 0.34, DRUM.r]));

  kit.onArrive((flowId) => {
    if (flowId === "tick") {
      for (const c of counters) c.bump = Math.min(c.bump + 0.03, 0.5);
      hub.pulse(0.35);
    } else if (flowId === "actions") {
      const c = counters[Math.floor(Math.random() * 9)];
      c.bump = Math.min(c.bump + 0.4, 0.8);
      c.lamp.pulse(1);
      hub.pulse(0.8);
    } else if (flowId === "rehydrate") {
      for (const c of counters) c.bump = Math.min(c.bump + 0.25, 0.8);
      hub.pulse(1);
    } else {
      hub.pulse(0.6);
    }
  });
  kit.onDepart(() => hub.pulse(0.5));

  kit.animate((dt) => {
    counters.forEach((c, i) => {
      c.bump = approach(c.bump, 0, 1.6, dt);
      const target = Math.max((ledgerBase[i] * (1 + c.bump) + ledger.surge * 0.4) * (1 - ledger.drain), 0.001);
      c.height = approach(c.height, target, 9, dt);
      c.mesh.scale.y = c.height;
    });
  });
  return { top };
}

export const storeShape: PieceShape = { kind: "custom", build };
