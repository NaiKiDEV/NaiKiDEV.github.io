import { Group, TorusGeometry, type BufferGeometry } from "three";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { boxAt, cylinderAt, hookGeometry, merge, rodX, rodZ, smooth } from "./draw";
import { SIGNAL_Y } from "./layout";

const BASE = { w: 4.8, d: 1.6, h: 0.1 };
const X = { listener: 1.75, fetch: -0.2, pipeline: -1.6 };
const BUS_Z = -0.55;
const SPLIT_X = -0.9;
const GALLOWS = { y: 1.15, reach: 0.34 };
const RAIL = { z0: -0.4, z1: 0.55 };
const FETCH_SECONDS = 2.6;
const BACK_Z = -BASE.d / 2 - 0.15;

export const LISTENER_IN: Vec3 = [X.listener, SIGNAL_Y, BACK_Z];
export const SIGNAL_IN: Vec3 = [SPLIT_X, SIGNAL_Y, BACK_Z];

function wiring(kit: Kit): void {
  const post = (x: number, z: number) => boxAt(0.08, SIGNAL_Y - 0.14, 0.08, x, BASE.h, z);
  kit.solid(boxAt(BASE.w, BASE.h, BASE.d, 0, 0, 0), { tone: 0.24 });
  kit.solid(
    merge([
      rodZ(0.035, BACK_Z, BUS_Z, SPLIT_X, SIGNAL_Y),
      rodX(0.035, X.pipeline, X.fetch, SIGNAL_Y, BUS_Z),
      rodZ(0.035, BACK_Z, -0.25, X.listener, SIGNAL_Y),
      post(SPLIT_X, BUS_Z),
      post(X.fetch, BUS_Z),
      post(X.listener, -0.4),
    ]),
    { tone: 0.66, edgeAngle: 50 },
  );
}

function listener(kit: Kit): { hook: Group; lamp: { pulse(s?: number): void } } {
  const x = X.listener;
  kit.solid(merge([cylinderAt(0.045, GALLOWS.y - BASE.h, x, BASE.h, -0.25, 16), rodZ(0.03, -0.25, -0.25 + GALLOWS.reach + 0.05, x, GALLOWS.y), ...pipeParts()]), { tone: 0.58 });
  const hook = new Group();
  hook.position.set(x, GALLOWS.y, -0.25 + GALLOWS.reach);
  kit.group.add(hook);
  hook.add(kit.solid(merge([hookGeometry(0.07, 0.018).rotateY(Math.PI / 2).translate(0, -0.08, 0), boxAt(0.012, 0.16, 0.012, 0, -0.32, 0), boxAt(0.26, 0.22, 0.05, 0, -0.56, 0)]), { tone: 0.84, edgeAngle: 40 }));
  const lamp = kit.indicator([x + 0.3, BASE.h + 0.01, BASE.d / 2 - 0.12], { size: 0.06 });
  return { hook, lamp };
}

function fetchRail(kit: Kit): { cart: Group; lamp: { pulse(s?: number): void } } {
  const x = X.fetch;
  kit.solid(merge([boxAt(0.32, 0.05, RAIL.z1 - RAIL.z0 + 0.3, x, BASE.h, (RAIL.z0 + RAIL.z1) / 2), boxAt(0.36, 0.3, 0.06, x, BASE.h, RAIL.z1 + 0.18), ...pipeSaddles()]), { tone: 0.42 });
  kit.lines([x - 0.1, BASE.h + 0.052, RAIL.z0 - 0.1, x - 0.1, BASE.h + 0.052, RAIL.z1 + 0.1, x + 0.1, BASE.h + 0.052, RAIL.z0 - 0.1, x + 0.1, BASE.h + 0.052, RAIL.z1 + 0.1], { opacity: 0.6 });
  const cart = new Group();
  cart.position.set(x, BASE.h + 0.05, RAIL.z0);
  kit.group.add(cart);
  cart.add(kit.solid(boxAt(0.28, 0.2, 0.26, 0, 0, 0), { tone: 0.84 }));
  cart.add(kit.lines([-0.1, 0.13, 0.131, 0.1, 0.13, 0.131, -0.1, 0.08, 0.131, 0.04, 0.08, 0.131], { opacity: 0.7 }));
  const lamp = kit.indicator([x + 0.3, BASE.h + 0.01, BASE.d / 2 - 0.12], { size: 0.06 });
  return { cart, lamp };
}

const PIPE = { x: X.pipeline, y: 0.42 };

function pipeSaddles(): BufferGeometry[] {
  const { x, y } = PIPE;
  return [boxAt(0.1, y - 0.12 - BASE.h, 0.1, x, BASE.h, -0.45), boxAt(0.1, y - 0.12 - BASE.h, 0.1, x, BASE.h, 0.55)];
}

function pipeParts(): BufferGeometry[] {
  const { x, y } = PIPE;
  return [rodZ(0.13, -0.65, 0.75, x, y, 28), boxAt(0.34, 0.36, 0.3, x, y - 0.18, 0.05), cylinderAt(0.025, 0.36, x, y + 0.18, 0.05, 12)];
}

function pipeline(kit: Kit): { wheel: Group; lamp: { pulse(s?: number): void } } {
  const { x, y } = PIPE;
  const wheel = new Group();
  wheel.position.set(x, y + 0.54, 0.05);
  kit.group.add(wheel);
  const rim = new TorusGeometry(0.17, 0.022, 6, 32).rotateX(Math.PI / 2);
  wheel.add(kit.solid(merge([rim, boxAt(0.34, 0.02, 0.025, 0, -0.01, 0), boxAt(0.025, 0.02, 0.34, 0, -0.01, 0)]), { tone: 0.82, edgeAngle: 40 }));
  const lamp = kit.indicator([x + 0.36, BASE.h + 0.01, BASE.d / 2 - 0.12], { size: 0.06 });
  return { wheel, lamp };
}

function build(kit: Kit): CustomBuild {
  wiring(kit);
  const hanging = listener(kit);
  const request = fetchRail(kit);
  const stream = pipeline(kit);
  let travel = 0;
  let held = 0;
  let dropped = 10;
  let spin = 0;
  kit.onArrive((flowId) => {
    if (flowId === "fetch") {
      held = 0.9;
      travel = 0;
      spin = Math.PI * 2;
      request.lamp.pulse(1);
      stream.lamp.pulse(1);
    }
    if (flowId === "manual") {
      dropped = 0;
      hanging.lamp.pulse(1);
    }
  });
  kit.animate((dt) => {
    held = Math.max(held - dt, 0);
    if (held === 0) travel = (travel + dt / FETCH_SECONDS) % 1;
    request.cart.position.z = RAIL.z0 + (RAIL.z1 - RAIL.z0) * smooth(travel);
    const turn = Math.min(spin, dt * 9);
    spin -= turn;
    stream.wheel.rotation.y += turn;
    dropped += dt;
    const gone = dropped < 0.45 ? smooth(dropped / 0.45) : 1 - smooth((dropped - 1.6) / 0.5);
    hanging.hook.position.y = GALLOWS.y - gone * 0.5;
    hanging.hook.scale.setScalar(Math.max(1 - gone, 0.001));
  });
  kit.inside("addEventListener", [X.listener, GALLOWS.y + 0.25, -0.1]);
  kit.inside("fetch", [X.fetch, 0.6, 0.1]);
  kit.inside("pipeline", [X.pipeline, 1.25, 0.05]);
  return { top: GALLOWS.y };
}

export const consumersShape: PieceShape = { kind: "custom", build };
