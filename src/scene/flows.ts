
import {
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  Line,
  Mesh,
  Points,
  TubeGeometry,
  Vector3,
  type Group,
} from "three";
import { ACCENT, INK, lineMaterial, packetMaterial, surfaceMaterial, type LineMaterial, type PacketMaterial } from "./materials";
import type { FlowKind, FlowSpec } from "./types";

const MAX_POINTS = 6000;
const EASE = 6;
const TAIL: Record<FlowKind, number> = { call: 5, event: 3, stream: 1 };
const SIZE: Record<FlowKind, number> = { call: 0.5, event: 0.4, stream: 0.24 };

interface Packet {
  s: number;
  speed: number;
  jitter: number;
}

export interface FlowLook {
  emphasis: number;
  ghost: number;
  presence: number;
}

export interface FlowHandle {
  id: string;
  spec: FlowSpec;
  setLook(target: Partial<FlowLook>): void;
  setRate(factor: number): void;
  settle(): void;
}

export interface FlowSystem {
  flows: Map<string, FlowHandle>;
  update(dt: number, motion: number): void;
  setPixelScale(scale: number, dpr: number): void;
  onArrive(handler: (flowId: string, to: string) => void): void;
  onDepart(handler: (flowId: string, from: string) => void): void;
}

interface FlowState extends FlowHandle {
  curve: CatmullRomCurve3;
  length: number;
  packets: Packet[];
  spawn: number;
  rate: number;
  rateTarget: number;
  look: FlowLook;
  target: FlowLook;
  line: LineMaterial;
  objects: readonly (Line | Mesh)[];
}

export function createFlows(root: Group, specs: readonly FlowSpec[]): FlowSystem {
  let arrive: (flowId: string, to: string) => void = () => {};
  let depart: (flowId: string, from: string) => void = () => {};
  const geometry = new BufferGeometry();
  const positions = new Float32Array(MAX_POINTS * 3);
  const sizes = new Float32Array(MAX_POINTS);
  const glows = new Float32Array(MAX_POINTS);
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("aSize", new BufferAttribute(sizes, 1));
  geometry.setAttribute("aGlow", new BufferAttribute(glows, 1));
  const material: PacketMaterial = packetMaterial();
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 10;
  root.add(points);

  const flows = new Map<string, FlowHandle>();
  const states: FlowState[] = specs.map((spec) => {
    const curve = new CatmullRomCurve3(spec.path.map((p) => new Vector3(...p)), false, "centripetal");
    const length = curve.getLength();
    const line = lineMaterial({ opacity: 0.32, dash: spec.kind === "event" ? 0.22 : 0 });
    const route = new Line(new BufferGeometry().setFromPoints(curve.getSpacedPoints(160)), line);
    route.computeLineDistances();
    root.add(route);
    let tube: Mesh | null = null;
    if (spec.kind === "stream") {
      tube = new Mesh(new TubeGeometry(curve, 160, 0.13, 12, false), surfaceMaterial(0.45, 0.22));
      tube.castShadow = true;
      tube.receiveShadow = true;
      root.add(tube);
    }
    const objects = tube ? [route, tube] : [route];
    const state: FlowState = {
      id: spec.id,
      spec,
      curve,
      length,
      packets: [],
      spawn: Math.random(),
      rate: 1,
      rateTarget: 1,
      look: { emphasis: 0, ghost: 0, presence: 1 },
      target: { emphasis: 0, ghost: 0, presence: 1 },
      line,
      objects,
      setLook(next) {
        Object.assign(state.target, next);
      },
      setRate(factor) {
        state.rateTarget = factor;
      },
      settle() {
        Object.assign(state.look, state.target);
      },
    };
    flows.set(spec.id, state);
    return state;
  });

  const at = new Vector3();
  const tangent = new Vector3();
  const side = new Vector3();
  const up = new Vector3(0, 1, 0);

  function update(dt: number, motion: number): void {
    const k = 1 - Math.exp(-dt * EASE);
    let n = 0;
    for (const f of states) {
      f.look.emphasis += (f.target.emphasis - f.look.emphasis) * k;
      f.look.ghost += (f.target.ghost - f.look.ghost) * k;
      f.look.presence += (f.target.presence - f.look.presence) * k;
      f.rate += (f.rateTarget - f.rate) * k;
      const lit = f.look.emphasis;
      const present = f.look.presence;
      for (const o of f.objects) o.visible = present > 0.01;
      f.line.uniforms.uColor.value.copy(INK).lerp(ACCENT, lit);
      f.line.uniforms.uOpacity.value = (0.3 + lit * 0.55) * (1 - f.look.ghost * 0.75) * present;
      if (f.target.presence <= 0 && present < 0.01) f.packets.length = 0;

      const speed = f.spec.speed * motion * (f.spec.kind === "stream" ? 0.6 + 0.4 * Math.min(f.rate, 3) : 1);
      f.spawn += dt * motion * f.spec.rate * f.rate * (f.target.presence > 0 ? 1 : 0);
      while (f.spawn >= 1) {
        f.spawn -= 1;
        const burst = f.spec.burst ?? 1;
        const v = speed * (0.85 + Math.random() * 0.3);
        for (let b = 0; b < burst; b++) f.packets.push({ s: -b * 0.22, speed: burst > 1 ? speed : v, jitter: Math.random() * Math.PI * 2 });
        depart(f.id, f.spec.from);
      }
      let kept = 0;
      for (const p of f.packets) {
        p.s += p.speed * dt;
        if (p.s < f.length) f.packets[kept++] = p;
        else arrive(f.id, f.spec.to);
      }
      f.packets.length = kept;

      const tail = TAIL[f.spec.kind];
      const size = SIZE[f.spec.kind] * (1 + lit * 0.35);
      const visible = (1 - f.look.ghost * 0.85) * present;
      for (const p of f.packets) {
        for (let i = 0; i < tail && n < MAX_POINTS; i++) {
          const s = p.s - i * 0.07;
          if (s < 0) break; 
          const u = s / f.length;
          f.curve.getPointAt(u, at);
          if (f.spec.kind === "stream") {
            f.curve.getTangentAt(u, tangent);
            side.crossVectors(tangent, up).normalize();
            const wob = Math.sin(p.jitter + s * 3) * 0.045;
            at.addScaledVector(side, wob).addScaledVector(up, Math.cos(p.jitter * 1.7 + s * 2) * 0.045);
          }
          const ends = Math.min(u * 12, (1 - u) * 12, 1);
          positions[n * 3] = at.x;
          positions[n * 3 + 1] = at.y;
          positions[n * 3 + 2] = at.z;
          sizes[n] = size * (1 - i / (tail + 1));
          glows[n] = ends * visible * (1 - i / tail) * (0.75 + lit * 0.25);
          n++;
        }
      }
    }
    geometry.setDrawRange(0, n);
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.aSize.needsUpdate = true;
    geometry.attributes.aGlow.needsUpdate = true;
  }

  return {
    flows,
    update,
    onArrive(handler) {
      arrive = handler;
    },
    onDepart(handler) {
      depart = handler;
    },
    setPixelScale(scale, dpr) {
      material.uniforms.uScale.value = scale;
      material.uniforms.uMaxSize.value = 20 * dpr;
    },
  };
}
