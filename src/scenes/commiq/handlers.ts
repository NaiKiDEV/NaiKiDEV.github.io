import { Group } from "three";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { boxAt, cylinderAt, merge } from "./draw";

const BASE = { w: 2.8, h: 0.12, d: 1.1 };
const RELAYS = [-0.95, -0.32, 0.32, 0.95];
const HOUSING = { w: 0.44, h: 0.36, d: 0.5 };
const BAR_Y = 1.15;
const OUTLET = { x: -1.12, y: BASE.h, z: 0.38 };

interface Relay {
  lever: Group;
  lamp: { pulse(strength?: number): void };
  kick: number;
}

function buildRelay(kit: Kit, x: number): Relay {
  const top = BASE.h + HOUSING.h;
  const lever = new Group();
  lever.position.set(x, top + 0.07, -0.16);
  lever.add(kit.box([0.05, 0.05, 0.42], { at: [0, 0, 0.21], tone: 0.82 }));
  kit.group.add(lever);
  return { lever, lamp: kit.indicator([x + 0.14, top + 0.01, 0.17], { size: 0.06 }), kick: 0 };
}

function buildWiring(kit: Kit): void {
  const coilY = BASE.h + 0.06;
  kit.solid(merge(RELAYS.map((x) => cylinderAt(0.1, HOUSING.h - 0.12, x, coilY, -0.04, 16))), { inner: true, tone: 0.8 });
  const wireY = BASE.h + 0.04;
  const front = HOUSING.d / 2 - 0.06;
  const wires: number[] = [OUTLET.x, wireY, front, RELAYS[RELAYS.length - 1], wireY, front];
  for (const x of RELAYS) wires.push(x, coilY, -0.04, x, wireY, front);
  wires.push(OUTLET.x, wireY, front, OUTLET.x, wireY, OUTLET.z);
  kit.lines(wires, { inner: true, opacity: 0.9 });
}

function build(kit: Kit): CustomBuild {
  kit.solid(boxAt(BASE.w, BASE.h, BASE.d, 0, 0, 0), { tone: 0.3 });
  const top = BASE.h + HOUSING.h;
  kit.solid(merge(RELAYS.map((x) => boxAt(HOUSING.w, HOUSING.h, HOUSING.d, x, BASE.h, 0))), { tone: 0.56 });
  kit.solid(
    merge([
      ...RELAYS.map((x) => cylinderAt(0.06, 0.08, x, top, -0.16, 16)),
      ...RELAYS.map((x) => cylinderAt(0.02, BAR_Y - top, x, top, -0.16, 8)),
      boxAt(BASE.w - 0.2, 0.06, 0.08, 0.1, BAR_Y, -0.16),
      cylinderAt(0.03, BAR_Y - BASE.h, 1.3, BASE.h, -0.16, 8),
    ]),
    { tone: 0.66 },
  );
  kit.solid(merge([boxAt(0.4, 0.08, 0.42, OUTLET.x, BASE.h, OUTLET.z), boxAt(0.4, 0.22, 0.04, OUTLET.x, BASE.h, OUTLET.z - 0.21)]), { tone: 0.5 });
  buildWiring(kit);
  const relays = RELAYS.map((x) => buildRelay(kit, x));
  const inlet = kit.indicator([1.3, BAR_Y + 0.1, -0.16], { size: 0.07 });
  const out = kit.box([0.16, 0.16, 0.16], { tone: 0.86 });
  out.position.set(OUTLET.x, BASE.h + 0.08, OUTLET.z);
  out.visible = false;
  const outLamp = kit.indicator([OUTLET.x, BASE.h + 0.3, OUTLET.z - 0.2], { size: 0.06 });
  let pop = 0;

  kit.onArrive((flowId) => {
    if (flowId !== "events") return;
    inlet.pulse(0.8);
    const relay = relays[Math.floor(Math.random() * relays.length)];
    relay.kick = 1;
    relay.lamp.pulse(1);
  });
  kit.onDepart((flowId) => {
    if (flowId !== "follow-up") return;
    pop = 1;
    outLamp.pulse(1);
  });
  kit.animate((dt) => {
    for (const r of relays) {
      r.kick = Math.max(r.kick - dt * 2.5, 0);
      r.lever.rotation.x = -0.55 * Math.sin(r.kick * Math.PI);
    }
    pop = Math.max(pop - dt * 2, 0);
    out.visible = pop > 0;
    out.scale.setScalar(Math.max(Math.sin(pop * Math.PI), 0.001));
  });
  return { top: BAR_Y + 0.1 };
}

export const handlersShape: PieceShape = { kind: "custom", build };

export const HANDLER_PORTS = {
  inlet: [1.3, BAR_Y + 0.12, -0.16],
  outlet: [OUTLET.x, BASE.h + 0.2, OUTLET.z],
} as const satisfies Record<string, Vec3>;
