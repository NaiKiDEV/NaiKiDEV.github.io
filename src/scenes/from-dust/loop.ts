import { Group } from "three";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { approach, boxAt, circleXY, cylinderAt, merge } from "./draw";
import { YAW } from "./layout";

const BASE = { w: 1.7, h: 0.12, d: 0.8 };
const WHEEL = { r: 0.62, t: 0.12, y: 1.28, teeth: 10 };
const GEAR = { r: 0.24, t: 0.1, x: 0.64, y: 0.5, teeth: 9 };
const TOOTH = { w: 0.1, h: 0.12 };
const STEP = (Math.PI * 2) / WHEEL.teeth;
const GEAR_SPEED = 2.6;

export const LOOP_TICK: Vec3 = [WHEEL.r + 0.16, WHEEL.y + 0.12, 0.08];

function gearGeometry(r: number, t: number, teeth: number) {
  const parts = [cylinderAt(r, t, 0, -t / 2, 0, 40).rotateX(Math.PI / 2)];
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * Math.PI * 2;
    const tooth = boxAt(TOOTH.w, TOOTH.h, t, 0, r - 0.02, 0);
    tooth.rotateZ(a);
    parts.push(tooth);
  }
  return merge(parts);
}

function wheelFace(): number[] {
  const z = WHEEL.t / 2 + 0.004;
  const out = [...circleXY(WHEEL.r * 0.72, z, 48), ...circleXY(0.1, z, 20)];
  for (let i = 0; i < WHEEL.teeth; i++) {
    const a = (i / WHEEL.teeth) * Math.PI * 2;
    out.push(Math.cos(a) * WHEEL.r * 0.5, Math.sin(a) * WHEEL.r * 0.5, z, Math.cos(a) * WHEEL.r * 0.7, Math.sin(a) * WHEEL.r * 0.7, z);
  }
  return out;
}

function pivot(kit: Kit, x: number, y: number): Group {
  const g = new Group();
  g.position.set(x, y, 0);
  kit.group.add(g);
  return g;
}

function build(kit: Kit): CustomBuild {
  kit.group.rotation.y = YAW.loop ?? 0;
  kit.solid(boxAt(BASE.w, BASE.h, BASE.d, 0.2, 0, 0), { tone: 0.3 });
  kit.solid(merge([boxAt(0.16, WHEEL.y - BASE.h, 0.16, 0, BASE.h, -0.16), boxAt(0.12, GEAR.y - BASE.h, 0.12, GEAR.x, BASE.h, -0.14)]), { tone: 0.55 });

  const wheel = pivot(kit, 0, WHEEL.y);
  const wheelMesh = kit.solid(gearGeometry(WHEEL.r, WHEEL.t, WHEEL.teeth), { tone: 0.66 });
  wheel.add(wheelMesh);
  const face = kit.lines(wheelFace(), { opacity: 0.6 });
  wheel.add(face);
  const hand = kit.box([0.05, WHEEL.r * 0.8, 0.03], { tone: 0.9, at: [0, 0, WHEEL.t / 2 + 0.02] });
  wheel.add(hand);

  const gear = pivot(kit, GEAR.x, GEAR.y);
  gear.add(kit.solid(gearGeometry(GEAR.r, GEAR.t, GEAR.teeth), { tone: 0.5 }));

  const lamp = kit.indicator([0, WHEEL.y + WHEEL.r + 0.2, 0.02], { size: 0.07 });
  kit.inside("requestAnimationFrame", [GEAR.x, GEAR.y, GEAR.t / 2]);
  kit.inside("100 ms accumulator", [0, WHEEL.y - 0.25, WHEEL.t / 2]);
  kit.inside("tick(dt)", [LOOP_TICK[0], LOOP_TICK[1], LOOP_TICK[2]]);

  let target = 0;
  kit.onDepart((flowId) => {
    if (flowId !== "tick") return;
    target -= STEP;
    lamp.pulse(0.7);
  });
  kit.animate((dt) => {
    wheel.rotation.z = approach(wheel.rotation.z, target, 30, dt);
    gear.rotation.z += dt * GEAR_SPEED;
  });
  return { top: WHEEL.y + WHEEL.r + 0.2 };
}

export const loopShape: PieceShape = { kind: "custom", build };
