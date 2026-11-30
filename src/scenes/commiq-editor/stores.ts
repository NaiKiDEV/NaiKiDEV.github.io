import { Group, type Mesh } from "three";
import { ring } from "../../scene/kit";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { boxAt, cylinderAt, merge } from "./draw";

const PLINTH = { r: 0.98, h: 0.1 };
const DISC = { r: 0.84, h: 0.1 };
const DISC_Y = [0.3, 0.74, 1.18];
const STORES = ["workspace", "terminal", "browser"];
const SPINDLE_R = 0.06;
const HUB = { r: 0.22, y: 1.4, h: 0.3 };
const RAIL = { top: 1.47, near: HUB.r - 0.02, far: 1.75, w: 0.26, t: 0.04 };
const RAIL_TURN = -Math.PI / 4;
const CUBE = 0.15;
const QUEUE = 6;
const SLOT0 = 0.4;
const PITCH = 0.22;
const SLIDE = 1.3;
const PROCESS = 0.55;
const NOTCH = (Math.PI * 2) / 12;

interface Cube {
  mesh: Mesh;
  s: number;
  grow: number;
  state: "idle" | "queued" | "entering";
}

const approach = (value: number, target: number, step: number): number =>
  value < target ? Math.min(value + step, target) : Math.max(value - step, target);

function onRail(s: number, y: number): Vec3 {
  return [-Math.sin(RAIL_TURN) * s, y, -Math.cos(RAIL_TURN) * s];
}

function discMarks(): number[] {
  const top = DISC.h + 0.002;
  const out = [...ring(DISC.r * 0.78, top, 56), ...ring(DISC.r * 0.4, top, 36)];
  for (let i = 0; i < 12; i++) {
    const a = i * NOTCH;
    const [r0, r1] = i === 0 ? [DISC.r * 0.42, DISC.r * 0.96] : [DISC.r * 0.82, DISC.r * 0.94];
    out.push(Math.cos(a) * r0, top, Math.sin(a) * r0, Math.cos(a) * r1, top, Math.sin(a) * r1);
  }
  return out;
}

function build(kit: Kit): CustomBuild {
  const railLength = RAIL.far - RAIL.near;
  const railMid = -(RAIL.near + railLength / 2);
  const postZ = -RAIL.far + 0.1;
  kit.solid(cylinderAt(PLINTH.r, PLINTH.h, 0, 0, 0, 64), { tone: 0.3 });
  kit.solid(merge([cylinderAt(SPINDLE_R, HUB.y - PLINTH.h, 0, PLINTH.h, 0, 20), cylinderAt(HUB.r, HUB.h, 0, HUB.y, 0, 40)]), { tone: 0.62 });

  const rail = new Group();
  rail.rotation.y = RAIL_TURN;
  kit.group.add(rail);
  rail.add(
    kit.solid(
      merge([
        boxAt(RAIL.w, RAIL.t, railLength, 0, RAIL.top - RAIL.t, railMid),
        boxAt(0.025, 0.05, railLength, -RAIL.w / 2 + 0.0125, RAIL.top, railMid),
        boxAt(0.025, 0.05, railLength, RAIL.w / 2 - 0.0125, RAIL.top, railMid),
        cylinderAt(0.035, RAIL.top - RAIL.t - 0.03, 0, 0.03, postZ, 16),
        cylinderAt(0.12, 0.03, 0, 0, postZ, 24),
      ]),
      { tone: 0.62 },
    ),
  );
  const z = -HUB.r - 0.001;
  const [y0, y1] = [RAIL.top, RAIL.top + 0.19];
  rail.add(kit.lines([-0.1, y0, z, 0.1, y0, z, 0.1, y0, z, 0.1, y1, z, 0.1, y1, z, -0.1, y1, z, -0.1, y1, z, -0.1, y0, z], { opacity: 0.8 }));

  const lampAngle = Math.PI / 4;
  const discs = DISC_Y.map((y, i) => {
    const mesh = kit.cylinder(DISC.r, DISC.h, { at: [0, y, 0], segments: 72, tone: 0.6 });
    mesh.add(kit.lines(discMarks(), { opacity: 0.55 }));
    mesh.rotation.y = i * 1.3;
    const lamp = kit.indicator([Math.cos(lampAngle) * DISC.r * 0.86, y + DISC.h + 0.01, Math.sin(lampAngle) * DISC.r * 0.86], { size: 0.05 });
    kit.inside(STORES[i], [Math.cos(lampAngle) * DISC.r, y + DISC.h / 2, Math.sin(lampAngle) * DISC.r]);
    return { mesh, lamp, target: mesh.rotation.y };
  });
  const hubLamp = kit.indicator([0, HUB.y + HUB.h + 0.01, 0], { size: 0.075 });

  const cubes: Cube[] = Array.from({ length: QUEUE }, () => {
    const mesh = kit.box([CUBE, CUBE, CUBE], { tone: 0.82 });
    rail.add(mesh);
    mesh.visible = false;
    return { mesh, s: RAIL.far, grow: 0, state: "idle" as Cube["state"] };
  });
  const waiting: Cube[] = [];
  let busy = 0;

  function processed(): void {
    const d = discs[Math.floor(Math.random() * discs.length)];
    d.target += NOTCH;
    d.lamp.pulse(0.8);
    hubLamp.pulse(1);
  }

  kit.onArrive((flowId) => {
    if (flowId !== "commands") return;
    const cube = cubes.find((c) => c.state === "idle");
    if (!cube) return;
    cube.state = "queued";
    cube.s = RAIL.far - CUBE;
    cube.grow = 0;
    cube.mesh.visible = true;
    waiting.push(cube);
  });

  kit.animate((dt) => {
    busy = Math.max(busy - dt, 0);
    const front = waiting[0];
    if (front && busy === 0 && front.s <= SLOT0 + 0.01) {
      waiting.shift();
      front.state = "entering";
      busy = PROCESS;
    }
    waiting.forEach((c, k) => {
      c.s = approach(c.s, SLOT0 + k * PITCH, SLIDE * dt);
      c.grow = Math.min(c.grow + dt * 5, 1);
    });
    for (const c of cubes) {
      if (c.state === "entering") {
        c.s = approach(c.s, 0, SLIDE * 0.8 * dt);
        c.grow = Math.min(c.grow, Math.max((c.s - 0.06) / (SLOT0 - 0.06), 0));
        if (c.s <= 0.06) {
          c.state = "idle";
          c.mesh.visible = false;
          processed();
        }
      }
      if (c.state === "idle") continue;
      c.mesh.position.set(0, RAIL.top, -c.s);
      c.mesh.scale.setScalar(Math.max(c.grow, 0.001));
    }
    const k = 1 - Math.exp(-dt * 5);
    for (const d of discs) d.mesh.rotation.y += (d.target - d.mesh.rotation.y) * k;
  });
  return { top: HUB.y + HUB.h };
}

export const storesShape: PieceShape = { kind: "custom", build };

export const STORES_INTAKE: Vec3 = onRail(RAIL.far - 0.08, RAIL.top + CUBE / 2);
