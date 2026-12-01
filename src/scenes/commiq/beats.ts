import { BoxGeometry, BufferGeometry, CatmullRomCurve3, EdgesGeometry, Float32BufferAttribute, Line, LineSegments, Mesh, Vector3 } from "three";
import { ACCENT, lineMaterial, surfaceMaterial } from "../../scene/materials";
import type { Beat, BeatContext, Vec3 } from "../../scene/types";
import { BUS_PORTS } from "./bus";
import { DEVTOOLS_PORTS } from "./devtools";
import { HOOKS_PORTS } from "./hooks";
import { smooth } from "./draw";
import { run, world } from "./layout";
import { PLUGIN_PORTS } from "./plugins";
import { ROUTES } from "./routes";
import { STORE_PORTS } from "./store";

const SEAL = { hold: [0.2, 4.9], probeOut: [0.4, 1.3], probeBack: [4.4, 5.1], knock: 0.7, carry: [1.6, 3.8], period: 7 };
const THREAD = { samples: 420, speed: 0.11, hold: 2.4 };
const REPORT_FLIGHT = 1.5;
const TAG = 0.15;

function outlined(geometry: BufferGeometry): Mesh {
  const mesh = new Mesh(geometry, surfaceMaterial(0.8));
  mesh.add(new LineSegments(new EdgesGeometry(geometry), lineMaterial({ color: ACCENT, opacity: 1 })));
  return mesh;
}

export function queueBeat(ctx: BeatContext): Beat {
  ctx.setFlowRate("command", 4.5);
  ctx.setFlowRate("follow-up", 2.4);
  ctx.setFlowRate("events", 2.2);
  return { update() {}, dispose() {} };
}

function arc(from: Vec3, to: Vec3, t: number, lift: number, out: Vector3): Vector3 {
  const e = smooth(t);
  lerpVec(from, to, e, out);
  out.y += Math.sin(e * Math.PI) * lift;
  return out;
}

export function errorsBeat(ctx: BeatContext): Beat {
  run.failing = true;
  ctx.setFlowRate("command", 2.2);
  ctx.setFlowRate("stream-plugins", 2);
  const from = world("store", STORE_PORTS.tray);
  const to = world("ui", HOOKS_PORTS.failed);
  const reports = Array.from({ length: 3 }, () => {
    const mesh = outlined(new BoxGeometry(0.22, 0.05, 0.16));
    mesh.visible = false;
    ctx.add(mesh);
    return { mesh, t: 1 };
  });
  let seen = run.failures;
  return {
    update(dt) {
      if (run.failures !== seen) {
        seen = run.failures;
        const free = reports.find((r) => r.t >= 1);
        if (free) free.t = 0;
      }
      for (const r of reports) {
        if (r.t >= 1) continue;
        r.t = Math.min(r.t + dt / REPORT_FLIGHT, 1);
        r.mesh.visible = r.t < 1;
        arc(from, to, r.t, 1.6, r.mesh.position);
      }
    },
    dispose() {
      run.failing = false;
    },
  };
}

function lerpVec(a: Vec3, b: Vec3, t: number, out: Vector3): Vector3 {
  return out.set(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
}

export function sealBeat(ctx: BeatContext): Beat {
  const probeFrom = world("plugins", PLUGIN_PORTS.probe);
  const glass = world("store", STORE_PORTS.glass);
  const persist = world("plugins", PLUGIN_PORTS.persist);
  const hatch = world("store", STORE_PORTS.hatch);
  const direction = new Vector3(glass[0] - probeFrom[0], glass[1] - probeFrom[1], glass[2] - probeFrom[2]);
  const reach = direction.length();
  const probe = outlined(new BoxGeometry(0.06, 0.06, 1).translate(0, 0, 0.5));
  probe.position.set(...probeFrom);
  probe.lookAt(new Vector3(...glass));
  ctx.add(probe);
  const plate = outlined(new BoxGeometry(0.5, 0.08, 0.36));
  ctx.add(plate);
  const at = new Vector3();
  ctx.setFlowRate("command", 2.6);
  let t = 0;
  let lastKnock = -1;
  return {
    update(dt) {
      t += dt;
      const s = ctx.reducedMotion ? 4.2 : t % SEAL.period;
      const out = smooth((s - SEAL.probeOut[0]) / (SEAL.probeOut[1] - SEAL.probeOut[0]));
      const back = smooth((s - SEAL.probeBack[0]) / (SEAL.probeBack[1] - SEAL.probeBack[0]));
      const extend = Math.max(out - back, 0);
      const touching = s >= SEAL.probeOut[1] && s < SEAL.probeBack[0];
      const knock = Math.floor((s - SEAL.probeOut[1]) / SEAL.knock);
      const recoil = touching ? 0.12 * Math.sin((((s - SEAL.probeOut[1]) % SEAL.knock) / SEAL.knock) * Math.PI) : 0;
      probe.scale.set(1, 1, Math.max(extend * reach - recoil, 0.001));
      probe.visible = extend > 0.01;
      if (touching && knock !== lastKnock) run.denied += 1;
      lastKnock = touching ? knock : -1;
      run.suspended = s >= SEAL.hold[0] && s < SEAL.hold[1];
      const carry = (s - SEAL.carry[0]) / (SEAL.carry[1] - SEAL.carry[0]);
      plate.visible = carry > 0 && carry < 1;
      lerpVec(persist, hatch, smooth(carry), at);
      at.y += Math.sin(Math.min(Math.max(carry, 0), 1) * Math.PI) * 0.6;
      plate.position.copy(at);
      if (s >= SEAL.carry[1] && s - dt < SEAL.carry[1]) run.restored += 1;
    },
    dispose() {
      run.suspended = false;
    },
  };
}

function threadCurve(): Vector3[] {
  const v = (p: Vec3): Vector3 => new Vector3(...p);
  const chamber = world("store", [0.2, 0.95, 0]);
  const legs: Vec3[][] = [
    [...ROUTES.command],
    [world("store", STORE_PORTS.intake), chamber, world("store", STORE_PORTS.mast)],
    [...ROUTES["bus-out"]],
    [world("bus", BUS_PORTS.inlet), world("bus", [-2.2, 1.6, -0.6]), world("bus", BUS_PORTS.tap), world("bus", [-2.4, 1.0, -0.4]), world("bus", BUS_PORTS.outlet)],
    [...ROUTES["bus-in"]],
    [world("store", STORE_PORTS.intake), chamber, world("store", STORE_PORTS.mast)],
    [...ROUTES["stream-devtools"]],
    [world("devtools", DEVTOOLS_PORTS.inlet), world("devtools", DEVTOOLS_PORTS.chainEnd)],
  ];
  const points: Vector3[] = [];
  for (const leg of legs) {
    const curve = new CatmullRomCurve3(leg.map(v), false, "centripetal");
    const per = Math.max(Math.round(THREAD.samples / legs.length), 8);
    points.push(...curve.getSpacedPoints(per));
  }
  return points;
}

const LEGS = 8;
const KEY_HOPS = [1, 2, 3, 5, 6];

function hopAt(leg: number): number {
  return leg === 3 ? leg + 0.5 : leg;
}

export function causeBeat(ctx: BeatContext): Beat {
  const points = threadCurve();
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(points.flatMap((p) => [p.x, p.y + 0.04, p.z]), 3));
  const thread = new Line(geometry, lineMaterial({ color: ACCENT, opacity: 1 }));
  thread.frustumCulled = false;
  ctx.add(thread);
  ctx.setFlowRate("bus-out", 0.6);
  ctx.setFlowRate("bus-in", 0.6);
  const tags = KEY_HOPS.map((leg, i) => {
    const point = points[Math.min(Math.round(hopAt(leg) * (points.length / LEGS)), points.length - 1)];
    const mesh = outlined(new BoxGeometry(TAG, TAG, TAG));
    mesh.position.set(point.x, point.y + 0.18 + (i === 3 ? 0.24 : 0), point.z);
    mesh.visible = false;
    ctx.add(mesh);
    return mesh;
  });
  const runTime = 1 / THREAD.speed;
  let t = 0;
  return {
    update(dt) {
      t += dt;
      const s = ctx.reducedMotion ? runTime : t % (runTime + THREAD.hold);
      const progress = Math.min(s / runTime, 1);
      const shown = Math.max(Math.floor(progress * points.length), 2);
      geometry.setDrawRange(0, shown);
      const legsDone = progress * LEGS;
      run.chain = KEY_HOPS.filter((leg) => legsDone >= hopAt(leg)).length - 1;
      tags.forEach((tag, i) => {
        tag.visible = i <= run.chain;
        tag.rotation.y += dt * 0.8;
      });
    },
    dispose() {
      run.chain = -1;
    },
  };
}
