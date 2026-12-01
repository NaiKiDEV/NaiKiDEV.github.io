import { BoxGeometry, Group, type Mesh } from "three";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { approach, boxAt, cylinderAt, frameXY, merge, rectXZ, type Lamp } from "./draw";
import { TERMINAL_FLOWS } from "./terminals";

const LANES = [-0.62, 0, 0.62];
const DIVIDERS = [-0.93, -0.31, 0.31, 0.93];
const ENTRY = { x0: -1.45, x1: -0.3, h: 0.32 };
const PLINTH = { w: 3.1, d: 2.3, h: 0.1 };
const BURST = 5;
const REFILL_SECONDS = 2;
const COIN = { r: 0.075, h: 0.05, x: -0.62 };
const ARM = { x: -1.34, y: 0.62, length: 0.56, t: 0.075 };
const RAISED = -Math.PI / 2;
const STAMP = { x: 0.35, top: 1.25, rest: 1.02, press: 0.66 };
const GAUGE = { x: 1.28, y: 0.62, w: 0.98, h: 0.72 };
const LANE_Y = 0.55;

interface Lane {
  tokens: number;
  arm: Group;
  coins: Mesh[];
  lamp: Lamp;
}

function laneParts(kit: Kit, z: number, divider: number): Lane {
  const post = kit.solid(cylinderAt(0.045, ARM.y - PLINTH.h + 0.03, ARM.x, PLINTH.h, z - 0.27, 16), { tone: 0.55 });
  post.castShadow = true;
  const arm = new Group();
  arm.position.set(ARM.x, ARM.y, z - 0.27);
  arm.rotation.x = RAISED;
  kit.group.add(arm);
  arm.add(kit.solid(new BoxGeometry(ARM.t, ARM.t, ARM.length).translate(0, 0, ARM.length / 2), { tone: 0.88 }));
  const bands: number[] = [];
  for (let s = 0.08; s < ARM.length; s += 0.12) bands.push(-ARM.t / 2 - 0.002, 0, s, -ARM.t / 2 - 0.002, 0, s + 0.06, 0, ARM.t / 2 + 0.002, s, 0, ARM.t / 2 + 0.002, s + 0.06);
  arm.add(kit.lines(bands, { opacity: 0.9 }));
  const coins = Array.from({ length: BURST }, (_, k) =>
    kit.solid(cylinderAt(COIN.r, COIN.h * 0.8, 0, 0, 0, 18), { tone: 0.82, at: [COIN.x, ENTRY.h + PLINTH.h + k * COIN.h, divider] }),
  );
  const lamp = kit.indicator([ARM.x - 0.08, ARM.y, z - 0.27], { size: 0.08 });
  return { tokens: BURST, arm, coins, lamp };
}

function buildFrame(kit: Kit): void {
  kit.solid(boxAt(PLINTH.w, PLINTH.h, PLINTH.d, 0, 0, 0), { tone: 0.26 });
  kit.solid(merge(DIVIDERS.map((z) => boxAt(ENTRY.x1 - ENTRY.x0, ENTRY.h, 0.08, (ENTRY.x0 + ENTRY.x1) / 2, PLINTH.h, z))), { tone: 0.46 });
  kit.solid(
    merge([
      boxAt(1.75, 0.7, 0.1, 0.55, PLINTH.h, -0.55),
      boxAt(1.75, 0.3, 0.1, 0.55, PLINTH.h, 0.55),
      boxAt(0.1, STAMP.top - PLINTH.h, 0.1, STAMP.x, PLINTH.h, -0.5),
      boxAt(0.1, STAMP.top - PLINTH.h, 0.1, STAMP.x, PLINTH.h, 0.5),
      boxAt(0.12, 0.1, 1.1, STAMP.x, STAMP.top, 0),
    ]),
    { tone: 0.5 },
  );
  const gauge = kit.solid(frameXY(GAUGE.w, GAUGE.h, 0.05, 0.05), { tone: 0.7, at: [GAUGE.x, GAUGE.y + PLINTH.h, 0], rotate: [0, Math.PI / 2, 0] });
  gauge.castShadow = true;
  const ticks: number[] = [];
  for (let i = 0; i <= 10; i++) {
    const z = -GAUGE.w / 2 + (GAUGE.w * i) / 10;
    const y = GAUGE.y + PLINTH.h + GAUGE.h / 2 + 0.02;
    ticks.push(GAUGE.x, y, z, GAUGE.x, y + (i % 5 === 0 ? 0.09 : 0.045), z);
  }
  kit.lines(ticks, { opacity: 0.75 });
  kit.lines(rectXZ(ENTRY.x0 - 0.05, -0.93, ENTRY.x0 + 0.02, 0.93, PLINTH.h + 0.003), { opacity: 0.5 });
}

function buildStamp(kit: Kit): Group {
  const head = new Group();
  head.position.set(STAMP.x, STAMP.rest, 0);
  kit.group.add(head);
  head.add(kit.solid(merge([boxAt(0.05, 0.22, 0.05, 0, 0, 0), boxAt(0.3, 0.12, 0.3, 0, -0.12, 0)]), { tone: 0.78 }));
  const hidden = kit.solid(boxAt(0.26, 0.02, 0.26, 0, -0.14, 0), { tone: 0.9, inner: true });
  head.add(hidden);
  return head;
}

function build(kit: Kit): CustomBuild {
  buildFrame(kit);
  const lanes = LANES.map((z, i) => laneParts(kit, z, DIVIDERS[i]));
  const stamp = buildStamp(kit);
  const stampLamp = kit.indicator([STAMP.x, STAMP.top + 0.12, 0], { size: 0.07 });
  const gaugeLamp = kit.indicator([GAUGE.x, GAUGE.y + PLINTH.h + GAUGE.h / 2 + 0.12, 0], { size: 0.05 });
  const pressQueue: number[] = [];
  let press = 0;
  kit.inside("1 per 2 s, burst 5", [ENTRY.x0, ENTRY.h + PLINTH.h, DIVIDERS[0]]);
  kit.inside("key to fingerprint", [STAMP.x, STAMP.press, 0.55]);
  kit.inside("500 x 300 max", [GAUGE.x, GAUGE.y + PLINTH.h, GAUGE.w / 2]);

  kit.onArrive((flowId) => {
    const i = TERMINAL_FLOWS.indexOf(flowId as (typeof TERMINAL_FLOWS)[number]);
    if (i < 0) return;
    const lane = lanes[i];
    if (lane.tokens < 1) {
      lane.lamp.pulse(1);
      return;
    }
    lane.tokens -= 1;
    lane.lamp.pulse(0.5);
    if (flowId !== "guest") pressQueue.push(0.55);
  });
  kit.onDepart((flowId) => {
    if (flowId === "session") gaugeLamp.pulse(0.8);
  });

  kit.animate((dt) => {
    for (const lane of lanes) {
      lane.tokens = Math.min(lane.tokens + dt / REFILL_SECONDS, BURST);
      const target = lane.tokens < 1 ? 0 : RAISED;
      lane.arm.rotation.x += (target - lane.arm.rotation.x) * (1 - Math.exp(-dt * 9));
      lane.coins.forEach((coin, k) => {
        const fill = Math.min(Math.max(lane.tokens - k, 0), 1);
        coin.visible = fill > 0.02;
        coin.scale.set(0.4 + 0.6 * fill, 1, 0.4 + 0.6 * fill);
      });
    }
    for (let q = 0; q < pressQueue.length; q++) pressQueue[q] -= dt;
    if (press === 0 && pressQueue.length > 0 && pressQueue[0] <= 0) {
      pressQueue.shift();
      press = 1;
    }
    if (press > 0) {
      press = approach(press, 0, dt * 2.6);
      const down = Math.sin((1 - press) * Math.PI);
      stamp.position.y = STAMP.rest - (STAMP.rest - STAMP.press) * down;
      if (press < 0.5 && press + dt * 2.6 >= 0.5) stampLamp.pulse(1);
    }
  });
  return { top: STAMP.top + 0.1 };
}

export const gateShape: PieceShape = { kind: "custom", build };

export const LANE_IN: readonly Vec3[] = LANES.map((z) => [ENTRY.x0 - 0.12, LANE_Y, z]);
export const GATE_OUT: Vec3 = [GAUGE.x + 0.15, LANE_Y + 0.1, 0];
export const GATE_UP: Vec3 = [STAMP.x - 0.1, STAMP.top + 0.15, -0.45];
