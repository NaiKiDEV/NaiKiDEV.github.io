
import type { LineSegments, Mesh } from "three";
import { rectOutline } from "../../scene/kit";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { boxAt, merge, type Lamp } from "./draw";

const CAB = { w: 1.72, h: 1.26, d: 1.36, base: 0.08 };
const ROWS = 4;
const FRONT = { w: 1.52, h: 0.24, t: 0.06, gap: 0.045 };
const BAR = { x0: -0.48, x1: 0.56 };
const SIX_HOURS = 11;
const SLIDE = 0.38;

interface Drawer {
  mesh: Mesh;
  fresh: LineSegments;
  expired: LineSegments;
  lamp: Lamp;
  age: number;
  save: number;
}

const rowY = (k: number): number => CAB.base + 0.07 + k * (FRONT.h + FRONT.gap);

function drawer(kit: Kit, k: number): Drawer {
  const front = CAB.d / 2;
  const mesh = kit.solid(merge([boxAt(FRONT.w, FRONT.h, FRONT.t, 0, 0, FRONT.t / 2), boxAt(FRONT.w - 0.1, FRONT.h - 0.06, 0.6, 0, 0.02, -0.3)]), {
    at: [0, rowY(k), front],
    tone: 0.62,
  });
  const z = FRONT.t + 0.002;
  const barY = FRONT.h * 0.32;
  mesh.add(kit.lines([-0.14, FRONT.h * 0.72, z, 0.14, FRONT.h * 0.72, z, BAR.x1, barY - 0.05, z, BAR.x1, barY + 0.05, z], { opacity: 0.8 }));
  const fresh = kit.lines([0, barY, z, BAR.x1 - BAR.x0, barY, z], { opacity: 0.9, dash: 0 });
  const expired = kit.lines([0, barY, z, BAR.x1 - BAR.x0, barY, z], { opacity: 0.6, dash: 0.05 });
  for (const bar of [fresh, expired]) {
    bar.position.x = BAR.x0;
    mesh.add(bar);
  }
  const lamp = kit.indicator([-(CAB.w + FRONT.w) / 4, rowY(k) + FRONT.h * 0.5, front + 0.004], { size: 0.04 });
  return { mesh, fresh, expired, lamp, age: 0.3 + k * 0.25, save: 1 };
}

function build(kit: Kit): CustomBuild {
  const { w, h, d, base } = CAB;
  kit.solid(merge([boxAt(w + 0.1, base, d + 0.1, 0, 0, 0), boxAt(w, h - base, d, 0, base, 0)]), { tone: 0.3 });
  kit.lines(rectOutline(0, h + 0.003, 0, w * 0.8, d * 0.8), { opacity: 0.5 });
  const drawers = Array.from({ length: ROWS }, (_, k) => drawer(kit, k));
  let next = 0;
  kit.onArrive((flowId) => {
    if (flowId !== "persist") return;
    const d = drawers[next];
    next = (next + 1) % ROWS;
    if (d.save < 1) return;
    d.save = 0;
    d.lamp.pulse(1);
  });
  kit.animate((dt) => {
    for (const d of drawers) {
      if (d.save < 1) {
        d.save = Math.min(d.save + dt / 0.9, 1);
        if (d.save >= 0.5 && d.age > 0) d.age = 0;
      }
      d.age += dt / SIX_HOURS;
      const over = d.age >= 1;
      d.fresh.visible = !over;
      d.expired.visible = over;
      d.fresh.scale.x = Math.max(d.age, 0.001);
      d.mesh.position.z = d.save < 1 ? CAB.d / 2 + SLIDE * Math.sin(d.save * Math.PI) : CAB.d / 2;
    }
  });
  return { top: h };
}

export const cacheShape: PieceShape = { kind: "custom", build };

export const CACHE_IN: Vec3 = [-CAB.w / 2 - 0.02, 0.55, 0];
