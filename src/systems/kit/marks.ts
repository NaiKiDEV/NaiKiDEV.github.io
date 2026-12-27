import { DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, NormalBlending, PlaneGeometry, ShaderMaterial, Vector3, Vector4, type Scene } from "three";
import { INK } from "../../scene/materials";

export const MAX_PARTS = 16;

const vertex = `
  #define PARTS ${MAX_PARTS}
  attribute vec3 aCentre;
  attribute vec3 aAcross;
  attribute vec3 aUp;
  attribute vec2 aKind;
  attribute vec3 aColor;
  attribute vec3 aState;
  uniform vec4 uPart[PARTS];
  varying vec2 vAt;
  varying vec2 vHalf;
  varying float vShape;
  varying vec3 vColor;
  varying vec3 vState;
  void main() {
    vec4 part = uPart[int(aKind.x + 0.5)];
    vHalf = vec2(length(aAcross), length(aUp));
    vAt = position.xy * 2.0 * (vHalf + 0.02);
    vShape = aKind.y;
    vColor = aColor;
    vState = vec3(aState.xy, aState.z * smoothstep(0.72, 1.0, part.w));
    vec3 across = aAcross / max(vHalf.x, 1e-4);
    vec3 up = aUp / max(vHalf.y, 1e-4);
    vec3 world = vec3(aCentre.x, aCentre.y * part.w, aCentre.z) + part.xyz + across * vAt.x + up * vAt.y;
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }
`;

const fragment = `
  uniform vec3 uInk;
  varying vec2 vAt;
  varying vec2 vHalf;
  varying float vShape;
  varying vec3 vColor;
  varying vec3 vState;
  float outline(vec2 half_) {
    if (vShape < 0.5) return length(vAt * min(half_.x, half_.y) / half_) - min(half_.x, half_.y);
    float r = min(half_.x, half_.y) * 0.24;
    vec2 q = abs(vAt) - half_ + r;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  }
  void main() {
    if (vState.z <= 0.003) discard;
    float edge = outline(vHalf);
    float aa = max(fwidth(edge), 1e-5);
    float level = clamp(vState.x, 0.0, 1.0);
    float size = vShape < 0.5 ? sqrt(level) : level;
    float grown = vShape < 0.5 ? outline(vHalf) + (1.0 - size) * min(vHalf.x, vHalf.y) : edge + (1.0 - size) * min(vHalf.x, vHalf.y);
    float body = (1.0 - smoothstep(-aa, aa * 0.4, grown)) * step(0.004, level);
    float rim = (1.0 - smoothstep(-aa * 0.2, aa * 0.8, edge)) * smoothstep(-aa * 2.0, -aa * 0.9, edge) * vState.y;
    float alpha = max(body, rim * (1.0 - body)) * vState.z;
    if (alpha <= 0.003) discard;
    gl_FragColor = vec4(mix(uInk, vColor, body), alpha);
  }
`;

export interface MarkRange {
  readonly start: number;
  readonly count: number;
}

export interface MarkFrame {
  centre: readonly [number, number, number];
  across: readonly [number, number, number];
  up: readonly [number, number, number];
}

export interface Marks {
  claim(count: number, part: number, shape: "dot" | "square"): MarkRange;
  place(index: number, frame: MarkFrame): void;
  move(index: number, x: number, y: number, z: number): void;
  paint(index: number, color: Vector3): void;
  state(index: number, level: number, rim: number, alpha: number): void;
  part(index: number, x: number, y: number, z: number, presence: number): void;
  flush(): boolean;
  dispose(): void;
}

export function createMarks(scene: Scene, capacity: number): Marks {
  const plane = new PlaneGeometry(1, 1);
  const geometry = new InstancedBufferGeometry();
  geometry.index = plane.index;
  geometry.setAttribute("position", plane.getAttribute("position"));
  const attribute = (name: string, size: number): InstancedBufferAttribute => {
    const made = new InstancedBufferAttribute(new Float32Array(capacity * size), size);
    made.setUsage(DynamicDrawUsage);
    geometry.setAttribute(name, made);
    return made;
  };
  const centre = attribute("aCentre", 3);
  const across = attribute("aAcross", 3);
  const up = attribute("aUp", 3);
  const kind = attribute("aKind", 2);
  const color = attribute("aColor", 3);
  const state = attribute("aState", 3);
  const parts = Array.from({ length: MAX_PARTS }, () => new Vector4(0, 0, 0, 0));
  const material = new ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: { uPart: { value: parts }, uInk: { value: INK.clone() } },
    transparent: true,
    blending: NormalBlending,
    depthWrite: false,
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  scene.add(mesh);
  geometry.instanceCount = 0;

  let used = 0;
  const stale = new Set<InstancedBufferAttribute>();

  function write(target: InstancedBufferAttribute, index: number, x: number, y: number, z: number): void {
    const list = target.array;
    const at = index * 3;
    if (list[at] === x && list[at + 1] === y && list[at + 2] === z) return;
    list[at] = x;
    list[at + 1] = y;
    list[at + 2] = z;
    stale.add(target);
  }

  return {
    claim(count, part, shape) {
      if (used + count > capacity) throw new Error(`the marks need room for ${used + count}, not ${capacity}`);
      const start = used;
      for (let i = start; i < start + count; i++) kind.setXY(i, part, shape === "dot" ? 0 : 1);
      stale.add(kind);
      used += count;
      geometry.instanceCount = used;
      return { start, count };
    },
    place(index, frame) {
      write(centre, index, ...frame.centre);
      write(across, index, ...frame.across);
      write(up, index, ...frame.up);
    },
    move(index, x, y, z) {
      write(centre, index, Math.fround(x), Math.fround(y), Math.fround(z));
    },
    paint(index, c) {
      write(color, index, Math.fround(c.x), Math.fround(c.y), Math.fround(c.z));
    },
    state(index, level, rim, alpha) {
      write(state, index, Math.fround(level), Math.fround(rim), Math.fround(alpha));
    },
    part(index, x, y, z, presence) {
      parts[index]?.set(x, y, z, presence);
    },
    flush() {
      if (stale.size === 0) return false;
      for (const a of stale) a.needsUpdate = true;
      stale.clear();
      return true;
    },
    dispose() {
      plane.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}
