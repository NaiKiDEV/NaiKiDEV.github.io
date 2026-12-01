import { Group, type Mesh } from "three";
import { ring } from "../../scene/kit";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { approach, boxAt, cylinderAt, merge, rectXY, smooth } from "./draw";
import { run } from "./layout";

const PLINTH = { w: 5.8, h: 0.14, d: 2.6 };
const RAIL = { x0: -2.78, x1: -0.1, y: 0.62, w: 0.36, t: 0.05 };
const GATE_X = -0.6;
const CUBE = 0.2;
const PITCH = 0.25;
const POOL = 14;
const CHAMBER = { x0: -0.45, x1: 0.85, z: 0.62, top: 1.55 };
const CX = (CHAMBER.x0 + CHAMBER.x1) / 2;
const PRESS = { w: 0.46, h: 0.22, rest: 1.18, down: RAIL.y + CUBE };
const MAST = { z: -0.32, y0: CHAMBER.top + 0.08, y1: 2.5, disc: 0.22 };
const CASE = { x0: 1.15, x1: 2.75, z: 0.62, y0: PLINTH.h + 0.06, h: 1.26 };
const CASE_X = (CASE.x0 + CASE.x1) / 2;
const HATCH = { x0: CASE_X - 0.42, x1: CASE_X + 0.42, y0: CASE.y0 + 0.06, y1: CASE.y0 + 0.5 };
const TRAY = { z: 1.1, y: PLINTH.h };
const SPEED = { slide: 1.4, enter: 1.7, chute: 1.6 };
const PRESS_TIME = 0.5;
const SWAP_TIME = 0.55;
const TRAY_SLOTS = 3;
const FEEDS = new Set(["command", "follow-up", "bus-in"]);
const EMITS = new Set(["events", "bus-out", "stream-plugins", "stream-devtools"]);

type CubeState = "idle" | "queued" | "entering" | "pressing" | "failing" | "rejected";

interface Cube {
  mesh: Mesh;
  x: number;
  y: number;
  z: number;
  grow: number;
  t: number;
  fails: boolean;
  state: CubeState;
}

interface Lamp {
  pulse(strength?: number): void;
}

function slotX(k: number): number {
  return GATE_X - 0.2 - k * PITCH;
}

function buildFrame(kit: Kit): void {
  kit.solid(boxAt(PLINTH.w, PLINTH.h, PLINTH.d, 0, 0, 0), { tone: 0.3 });
  const railLength = RAIL.x1 - RAIL.x0;
  const railMid = (RAIL.x0 + RAIL.x1) / 2;
  kit.solid(
    merge([
      boxAt(railLength, RAIL.t, RAIL.w, railMid, RAIL.y - RAIL.t, 0),
      boxAt(railLength, 0.05, 0.03, railMid, RAIL.y, -RAIL.w / 2 + 0.015),
      boxAt(railLength, 0.05, 0.03, railMid, RAIL.y, RAIL.w / 2 - 0.015),
      boxAt(0.12, RAIL.y - RAIL.t - PLINTH.h, 0.2, -2.45, PLINTH.h, 0),
      boxAt(0.12, RAIL.y - RAIL.t - PLINTH.h, 0.2, -1.15, PLINTH.h, 0),
      boxAt(0.6, RAIL.y - RAIL.t - PLINTH.h, 0.6, CX, PLINTH.h, 0),
      boxAt(0.6, RAIL.t, 0.6, CX, RAIL.y - RAIL.t, 0),
    ]),
    { tone: 0.62 },
  );
  const ticks: number[] = [];
  for (let k = 0; k < 8; k++) {
    const x = slotX(k);
    ticks.push(x - CUBE / 2 - 0.02, RAIL.y + 0.002, RAIL.w / 2 - 0.04, x - CUBE / 2 - 0.02, RAIL.y + 0.002, -RAIL.w / 2 + 0.04);
  }
  kit.lines(ticks, { opacity: 0.45 });
  kit.solid(
    merge([
      cylinderAt(0.035, 1.05 - PLINTH.h, GATE_X, PLINTH.h, -0.26, 12),
      cylinderAt(0.035, 1.05 - PLINTH.h, GATE_X, PLINTH.h, 0.26, 12),
      boxAt(0.08, 0.08, 0.64, GATE_X, 1.05, 0),
    ]),
    { tone: 0.7 },
  );
}

function buildChamber(kit: Kit): Mesh {
  const posts: ReturnType<typeof boxAt>[] = [];
  for (const x of [CHAMBER.x0, CHAMBER.x1]) for (const z of [-CHAMBER.z, CHAMBER.z]) posts.push(boxAt(0.07, CHAMBER.top - PLINTH.h, 0.07, x, PLINTH.h, z));
  posts.push(boxAt(CHAMBER.x1 - CHAMBER.x0 + 0.1, 0.08, CHAMBER.z * 2 + 0.1, CX, CHAMBER.top, 0));
  posts.push(boxAt(CHAMBER.x1 - CHAMBER.x0, 0.9, 0.04, CX, PLINTH.h, -CHAMBER.z));
  kit.solid(merge(posts), { tone: 0.5 });
  kit.solid(cylinderAt(0.04, MAST.y1 - MAST.y0, CX, MAST.y0, MAST.z, 12), { tone: 0.7 });
  kit.solid(cylinderAt(MAST.disc, 0.05, CX, MAST.y1, MAST.z, 32), { tone: 0.78 });
  kit.solid(
    merge([
      boxAt(0.84, 0.05, 0.46, CX, PLINTH.h, TRAY.z),
      boxAt(0.84, 0.12, 0.04, CX, PLINTH.h, TRAY.z + 0.23),
      boxAt(0.04, 0.12, 0.46, CX - 0.42, PLINTH.h, TRAY.z),
      boxAt(0.04, 0.12, 0.46, CX + 0.42, PLINTH.h, TRAY.z),
    ]),
    { tone: 0.42 },
  );
  kit.solid(
    boxAt(0.36, 0.04, 0.62, 0, 0, 0)
      .rotateX(0.62)
      .translate(CX, RAIL.y - 0.33, CHAMBER.z + 0.18),
    { tone: 0.55 },
  );
  const rod = kit.solid(cylinderAt(0.03, CHAMBER.top - PRESS.down, CX, PRESS.h, 0, 10), { tone: 0.7, noEdges: true });
  const head = kit.box([PRESS.w, PRESS.h, PRESS.w], { tone: 0.74 });
  const press = new Group();
  press.add(head, rod);
  press.position.set(0, PRESS.rest, 0);
  head.position.set(CX, 0, 0);
  kit.group.add(press);
  return head;
}

function buildCase(kit: Kit): void {
  const w = CASE.x1 - CASE.x0;
  kit.solid(boxAt(w + 0.12, 0.06, CASE.z * 2 + 0.12, CASE_X, PLINTH.h, 0), { tone: 0.5 });
  kit.box([w, CASE.h, CASE.z * 2], { at: [CASE_X, CASE.y0, 0], glass: true, tone: 0.8 });
  const hatch: number[] = [];
  const zf = CASE.z + 0.003;
  for (let i = 1; i < 9; i++) {
    const x = CASE.x0 + (w * i) / 9;
    hatch.push(x, CASE.y0 + CASE.h, zf, x - 0.22, CASE.y0 + CASE.h - 0.22, zf);
  }
  kit.lines(hatch, { opacity: 0.35 });
  kit.lines(rectXY(HATCH.x0, HATCH.y0, HATCH.x1, HATCH.y1, zf), { opacity: 0.85 });
}

function stateBlock(kit: Kit): Group {
  const block = new Group();
  const plates = [
    [1.16, 0.84],
    [0.86, 0.62],
    [0.56, 0.42],
  ];
  block.add(kit.solid(merge(plates.map(([w, d], i) => boxAt(w, 0.1, d, 0, i * 0.14, 0))), { tone: 0.8 }));
  block.position.set(CASE_X, CASE.y0 + 0.08, 0);
  kit.group.add(block);
  return block;
}

function makeCubes(kit: Kit): Cube[] {
  return Array.from({ length: POOL }, () => {
    const mesh = kit.box([CUBE, CUBE, CUBE], { tone: 0.86 });
    mesh.visible = false;
    return { mesh, x: RAIL.x0, y: RAIL.y, z: 0, grow: 0, t: 0, fails: false, state: "idle" as CubeState };
  });
}

function rings(kit: Kit): { emit(): void; tick(dt: number): void } {
  const loops = Array.from({ length: 3 }, () => {
    const object = kit.lines(ring(1, 0, 40), { opacity: 0.7, dash: 0 });
    object.position.set(CX, MAST.y1 + 0.06, MAST.z);
    object.visible = false;
    return { object, age: 1 };
  });
  let next = 0;
  return {
    emit() {
      const loop = loops[next];
      next = (next + 1) % loops.length;
      loop.age = 0;
      loop.object.visible = true;
    },
    tick(dt) {
      for (const loop of loops) {
        if (loop.age >= 1) continue;
        loop.age = Math.min(loop.age + dt / 0.9, 1);
        const r = MAST.disc + loop.age * 0.75;
        loop.object.scale.set(r, 1, r);
        loop.object.visible = loop.age < 1;
      }
    },
  };
}

function swapper(kit: Kit): { swap(fromHatch: boolean): void; tick(dt: number): void } {
  const blocks = [stateBlock(kit), stateBlock(kit)];
  blocks[1].visible = false;
  let current = 0;
  let t = 1;
  let fromHatch = false;
  const rest = blocks[0].position.clone();
  return {
    swap(hatch) {
      if (t < 1) return;
      current = 1 - current;
      fromHatch = hatch;
      t = 0;
      blocks[current].visible = true;
    },
    tick(dt) {
      if (t >= 1) return;
      t = Math.min(t + dt / SWAP_TIME, 1);
      const e = smooth(t);
      const incoming = blocks[current];
      const outgoing = blocks[1 - current];
      outgoing.scale.set(1, Math.max(1 - e * 1.4, 0.001), 1);
      outgoing.visible = t < 0.72;
      incoming.scale.setScalar(0.4 + 0.6 * e);
      incoming.position.set(rest.x, rest.y + (fromHatch ? 0 : 0.75 * (1 - e)), rest.z + (fromHatch ? 0.9 * (1 - e) : 0));
    },
  };
}

function build(kit: Kit): CustomBuild {
  buildFrame(kit);
  const head = buildChamber(kit);
  buildCase(kit);
  const state = swapper(kit);
  const waves = rings(kit);
  const cubes = makeCubes(kit);
  const barrier = kit.box([0.06, 0.06, 0.52], { tone: 0.84 });
  barrier.position.set(GATE_X, 1.0, 0);
  const lamps: Record<string, Lamp> = {
    gate: kit.indicator([GATE_X, 1.16, 0], { size: 0.07 }),
    mast: kit.indicator([CX, MAST.y1 + 0.08, MAST.z], { size: 0.09 }),
    glass: kit.indicator([CASE_X, CASE.y0 + 0.9, CASE.z + 0.01], { size: 0.1 }),
    error: kit.indicator([CX + 0.3, TRAY.y + 0.13, TRAY.z + 0.26], { size: 0.09 }),
    state: kit.indicator([CASE_X, CASE.y0 + CASE.h + 0.01, 0], { size: 0.07 }),
  };
  kit.inside("queue", [slotX(4), RAIL.y + 0.2, 0]);
  kit.inside("command handler", [CX, PRESS.rest + 0.1, CHAMBER.z]);
  kit.inside("frozen state", [CASE_X, CASE.y0 + CASE.h, CASE.z]);
  kit.inside("stream", [CX, MAST.y1 + 0.1, MAST.z]);
  kit.inside("onError", [CX + 0.35, TRAY.y + 0.1, TRAY.z + 0.2]);

  const waiting: Cube[] = [];
  const rejected: Cube[] = [];
  let active: Cube | null = null;
  let failToggle = false;
  let seenDenied = run.denied;
  let seenRestored = run.restored;

  kit.onArrive((flowId) => {
    if (!FEEDS.has(flowId)) return;
    const cube = cubes.find((c) => c.state === "idle");
    if (!cube || waiting.length >= 9) return;
    Object.assign(cube, { state: "queued", x: RAIL.x0 + CUBE / 2, y: RAIL.y, z: 0, grow: 0, t: 0 });
    cube.mesh.visible = true;
    waiting.push(cube);
  });
  kit.onDepart((flowId) => {
    if (!EMITS.has(flowId)) return;
    lamps.mast.pulse(0.6);
  });

  function finish(cube: Cube): void {
    cube.state = "idle";
    cube.mesh.visible = false;
    active = null;
  }

  function startNext(): void {
    const front = waiting[0];
    if (active || run.suspended || !front || front.x < slotX(0) - 0.02) return;
    waiting.shift();
    front.state = "entering";
    active = front;
    lamps.gate.pulse(1);
  }

  function stepActive(dt: number): void {
    const c = active;
    if (!c) return;
    if (c.state === "entering") {
      c.x = approach(c.x, CX, SPEED.enter * dt);
      if (c.x === CX) Object.assign(c, { state: "pressing", t: 0 });
      return;
    }
    if (c.state === "pressing") {
      c.t += dt / PRESS_TIME;
      const press = Math.sin(Math.min(c.t, 1) * Math.PI);
      head.parent?.position.setY(PRESS.rest - (PRESS.rest - PRESS.down) * press);
      if (c.t < 1) return;
      failToggle = !failToggle;
      if (run.failing && failToggle) {
        Object.assign(c, { state: "failing", t: 0 });
        return;
      }
      state.swap(false);
      waves.emit();
      lamps.mast.pulse(1);
      lamps.state.pulse(0.8);
      finish(c);
      return;
    }
    c.t = Math.min(c.t + (dt * SPEED.chute) / 0.9, 1);
    c.z = c.t * TRAY.z;
    c.y = RAIL.y - c.t * (RAIL.y - TRAY.y - 0.06);
    if (c.t < 1) return;
    lamps.error.pulse(1);
    waves.emit();
    run.failures += 1;
    reject(c);
  }

  function reject(cube: Cube): void {
    rejected.push(cube);
    if (rejected.length > TRAY_SLOTS) {
      const oldest = rejected.shift();
      if (oldest) Object.assign(oldest, { state: "idle" }).mesh.visible = false;
    }
    cube.state = "rejected";
    active = null;
  }

  function settleTray(dt: number): void {
    if (!run.failing && rejected.length > 0) {
      for (const c of rejected.splice(0)) Object.assign(c, { state: "idle" }).mesh.visible = false;
    }
    rejected.forEach((c, i) => {
      c.x = approach(c.x, CX - 0.2 + i * 0.2, dt);
      c.z = TRAY.z + 0.04;
      c.y = TRAY.y + 0.06;
    });
  }

  function watchSignals(): void {
    if (run.denied !== seenDenied) {
      seenDenied = run.denied;
      lamps.glass.pulse(1);
    }
    if (run.restored !== seenRestored) {
      seenRestored = run.restored;
      state.swap(true);
      lamps.state.pulse(1);
    }
  }

  kit.animate((dt) => {
    watchSignals();
    startNext();
    waiting.forEach((c, k) => {
      c.x = approach(c.x, slotX(k), SPEED.slide * dt);
      c.grow = Math.min(c.grow + dt * 5, 1);
    });
    stepActive(dt);
    settleTray(dt);
    for (const c of cubes) {
      if (c.state === "idle") continue;
      c.mesh.position.set(c.x, c.y, c.z);
      c.mesh.scale.setScalar(Math.max(c.grow, 0.001));
    }
    const barrierY = run.suspended ? RAIL.y + 0.04 : 1.0;
    barrier.position.y += (barrierY - barrier.position.y) * (1 - Math.exp(-dt * 8));
    state.tick(dt);
    waves.tick(dt);
  });
  return { top: MAST.y1 + 0.1 };
}

export const storeShape: PieceShape = { kind: "custom", build };

export const STORE_PORTS = {
  intake: [RAIL.x0 + 0.05, RAIL.y + 0.14, 0],
  mast: [CX, MAST.y1 + 0.12, MAST.z],
  state: [CASE_X, CASE.y0 + CASE.h + 0.05, 0],
  glass: [CASE_X, CASE.y0 + 0.75, CASE.z + 0.02],
  hatch: [CASE_X, (HATCH.y0 + HATCH.y1) / 2, CASE.z + 0.02],
  tray: [CX, TRAY.y + 0.2, TRAY.z + 0.05],
} as const satisfies Record<string, Vec3>;
