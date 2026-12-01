import { Group, type Mesh } from "three";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { boxAt, cylinderAt, merge, rectXY } from "./draw";

const BASE = { w: 3.7, h: 0.14, d: 1.4 };
const WALL = { z: -0.58, h: 0.62, t: 0.1 };
const SLOT = { x: 0, w: 0.5, y0: 0.3, y1: 0.5 };
const CART = { w: 0.86, d: 0.8, z: 0.08 };
const X = { effects: -1.2, otel: 0, persist: 1.2 };
const EFFECTS_H = 0.4;
const OTEL_H = 0.3;
const PERSIST = { r: 0.34, h: 0.52 };
const SPANS = [
  { x: -0.3, len: 0.62, z: -0.24 },
  { x: -0.18, len: 0.38, z: -0.08 },
  { x: -0.02, len: 0.3, z: 0.08 },
  { x: 0.08, len: 0.22, z: 0.24 },
];
const SWEEP = 2.2;

interface Lamp {
  pulse(strength?: number): void;
}

function buildEffects(kit: Kit): { pointer: Group; lamp: Lamp } {
  const x = X.effects;
  const top = BASE.h + EFFECTS_H;
  kit.solid(merge([boxAt(CART.w, EFFECTS_H, CART.d, x, BASE.h, CART.z), cylinderAt(0.28, 0.05, x, top, CART.z, 40)]), { tone: 0.56 });
  const ticks: number[] = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ticks.push(x + Math.cos(a) * 0.2, top + 0.052, CART.z + Math.sin(a) * 0.2, x + Math.cos(a) * 0.26, top + 0.052, CART.z + Math.sin(a) * 0.26);
  }
  kit.lines(ticks, { opacity: 0.6 });
  const pointer = new Group();
  pointer.position.set(x, top + 0.06, CART.z);
  pointer.add(kit.box([0.03, 0.03, 0.22], { at: [0, 0, -0.11], tone: 0.9 }));
  kit.group.add(pointer);
  return { pointer, lamp: kit.indicator([x + 0.34, top + 0.01, CART.z + 0.32], { size: 0.06 }) };
}

function buildOtel(kit: Kit): { spans: Mesh[]; lamp: Lamp } {
  const x = X.otel;
  const top = BASE.h + OTEL_H;
  kit.solid(boxAt(CART.w, OTEL_H, CART.d, x, BASE.h, CART.z), { tone: 0.5 });
  const spans = SPANS.map((s) => {
    const bar = kit.solid(boxAt(1, 0.07, 0.1, 0.5, 0, 0), { tone: 0.9, noEdges: true });
    bar.position.set(x + s.x, top, CART.z + s.z);
    bar.scale.x = s.len;
    return bar;
  });
  return { spans, lamp: kit.indicator([x + 0.34, top + 0.01, CART.z + 0.32], { size: 0.06 }) };
}

function buildPersist(kit: Kit): { disc: Mesh; lamp: Lamp } {
  const x = X.persist;
  kit.solid(boxAt(CART.w, 0.1, CART.d, x, BASE.h, CART.z), { tone: 0.46 });
  kit.solid(cylinderAt(PERSIST.r, PERSIST.h, x, BASE.h + 0.1, CART.z, 40), { tone: 0.6 });
  const top = BASE.h + 0.1 + PERSIST.h;
  const disc = kit.cylinder(PERSIST.r * 0.9, 0.05, { at: [x, top, CART.z], tone: 0.8, segments: 40 });
  disc.add(kit.lines([0, 0.052, 0, PERSIST.r * 0.8, 0.052, 0], { opacity: 0.8 }));
  return { disc, lamp: kit.indicator([x, top + 0.07, CART.z], { size: 0.07 }) };
}

function buildSealedFacade(kit: Kit): void {
  const y = BASE.h + WALL.h * 0.45;
  const methods = [-0.33, -0.11, 0.11, 0.33];
  methods.forEach((x) => kit.solid(boxAt(0.16, 0.16, 0.16, SLOT.x + x, y - 0.08, WALL.z), { inner: true, tone: 0.8 }));
  const wires: number[] = [];
  const busY = BASE.h + 0.08;
  const busZ = WALL.z + 0.2;
  wires.push(SLOT.x, y - 0.08, WALL.z, SLOT.x, busY, busZ);
  wires.push(X.effects, busY, busZ, X.persist, busY, busZ);
  for (const x of Object.values(X)) wires.push(x, busY, busZ, x, busY + 0.15, CART.z);
  kit.lines(wires, { inner: true, opacity: 0.9 });
  kit.inside("sealed store", [SLOT.x, y + 0.12, WALL.z]);
}

function build(kit: Kit): CustomBuild {
  kit.solid(boxAt(BASE.w, BASE.h, BASE.d, 0, 0, 0), { tone: 0.3 });
  kit.solid(boxAt(BASE.w - 0.1, WALL.h, WALL.t, 0, BASE.h, WALL.z), { tone: 0.44 });
  const zf = WALL.z + WALL.t / 2 + 0.003;
  kit.lines(rectXY(SLOT.x - SLOT.w / 2, BASE.h + SLOT.y0, SLOT.x + SLOT.w / 2, BASE.h + SLOT.y1, zf), { opacity: 0.85 });
  buildSealedFacade(kit);
  const slotLamp = kit.indicator([SLOT.x, BASE.h + WALL.h + 0.01, WALL.z], { size: 0.07 });
  const effects = buildEffects(kit);
  const otel = buildOtel(kit);
  const persist = buildPersist(kit);
  kit.inside("effects", [X.effects, BASE.h + EFFECTS_H + 0.1, CART.z + CART.d / 2]);
  kit.inside("otel", [X.otel, BASE.h + OTEL_H + 0.1, CART.z + CART.d / 2]);
  kit.inside("persist", [X.persist, BASE.h + PERSIST.h + 0.2, CART.z + CART.d / 2]);

  let sweep = 1;
  let spanT = 1;
  let discTarget = 0;
  kit.onArrive((flowId) => {
    if (flowId !== "stream-plugins") return;
    slotLamp.pulse(1);
    effects.lamp.pulse(0.8);
    otel.lamp.pulse(0.8);
    persist.lamp.pulse(0.8);
    sweep = 0;
    spanT = 0;
    discTarget += Math.PI / 5;
  });
  kit.animate((dt) => {
    sweep = Math.min(sweep + dt / SWEEP, 1);
    effects.pointer.rotation.y = -sweep * Math.PI * 1.6;
    spanT = Math.min(spanT + dt / 1.4, 1);
    otel.spans.forEach((bar, i) => {
      const local = Math.min(Math.max((spanT - i * 0.16) / 0.4, 0), 1);
      bar.scale.x = Math.max(SPANS[i].len * local, 0.001);
    });
    persist.disc.rotation.y += (discTarget - persist.disc.rotation.y) * (1 - Math.exp(-dt * 5));
  });
  return { top: BASE.h + WALL.h + 0.1 };
}

export const pluginsShape: PieceShape = { kind: "custom", build };

export const PLUGIN_PORTS = {
  inlet: [SLOT.x, BASE.h + (SLOT.y0 + SLOT.y1) / 2, WALL.z + 0.06],
  persist: [X.persist, BASE.h + 0.1 + PERSIST.h * 0.5, CART.z - PERSIST.r - 0.02],
  probe: [X.otel + 0.2, BASE.h + OTEL_H + 0.1, CART.z - CART.d / 2],
} as const satisfies Record<string, Vec3>;
