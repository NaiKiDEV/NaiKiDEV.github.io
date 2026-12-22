import {
  AddEquation,
  BufferAttribute,
  BufferGeometry,
  CustomBlending,
  DoubleSide,
  Matrix4,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  ShaderMaterial,
  Triangle,
  Vector3,
  ZeroFactor,
  type Object3D,
} from "three";
import { ACCENT, INK, type IndicatorMaterial } from "./materials";
import type { Vec3 } from "./types";

const SEARCH = 0.2;
const LIFT = 0.006;
const REACH = 3.4;

const signalVertex =  `
  attribute vec2 aCorner;
  attribute vec3 aSpread;
  attribute float aSize;
  attribute float aLevel;
  varying vec2 vUv;
  varying float vLevel;
  void main() {
    vLevel = aLevel;
    vUv = aCorner * ${REACH.toFixed(1)};
    float seated = step(1e-8, dot(aSpread, aSpread));
    vec4 mv = modelViewMatrix * vec4(position + aSpread * ${REACH.toFixed(1)}, 1.0);
    mv.xy += aCorner * aSize * ${REACH.toFixed(1)} * (1.0 - seated);
    mv.xyz += normalize(-mv.xyz) * aSize * 1.2;
    gl_Position = projectionMatrix * mv;
  }
`;

const signalFragment =  `
  uniform vec3 uInk;
  uniform vec3 uAccent;
  uniform float uDim;
  varying vec2 vUv;
  varying float vLevel;
  void main() {
    float r = length(vUv);
    if (r > ${REACH.toFixed(1)}) discard;
    float aa = max(fwidth(r), 0.04);
    float lit = clamp(vLevel, 0.0, 1.0);
    float lens = (1.0 - smoothstep(0.7 - aa, 0.7 + aa, r)) * lit;
    float pool = 1.0 - smoothstep(0.2, ${REACH.toFixed(1)}, r);
    pool *= pool * lit * (1.0 - lens);
    float crisp = lens * uDim;
    vec3 mark = mix(uInk, uAccent, smoothstep(0.0, 0.25, lit));
    gl_FragColor = vec4(mark * crisp + uAccent * pool * 0.9 * uDim, crisp);
  }
`;

export interface Signal {
  at: Vec3;
  size: number;
}

export function signalMaterial(): IndicatorMaterial {
  const material = new ShaderMaterial({
    vertexShader: signalVertex,
    fragmentShader: signalFragment,
    uniforms: {
      uInk: { value: INK.clone() },
      uAccent: { value: ACCENT.clone() },
      uDim: { value: 1 },
    },
    side: DoubleSide,
    transparent: true,
    depthWrite: false,
  });
  material.blending = CustomBlending;
  material.blendEquation = AddEquation;
  material.blendSrc = OneFactor;
  material.blendDst = OneFactor;
  material.blendEquationAlpha = AddEquation;
  material.blendSrcAlpha = ZeroFactor;
  material.blendDstAlpha = OneMinusSrcAlphaFactor;
  return material as IndicatorMaterial;
}

interface Seat {
  at: Vector3;
  normal: Vector3 | null;
}

function seatsOn(surfaces: readonly Mesh[], root: Object3D, signals: readonly Signal[]): Seat[] {
  const seats: Seat[] = signals.map((s) => ({ at: new Vector3(...s.at), normal: null }));
  const wanted = seats.map((s) => s.at.clone());
  const nearest = signals.map(() => SEARCH);
  root.updateWorldMatrix(true, true);
  const toRoot = new Matrix4().copy(root.matrixWorld).invert();
  const local = new Matrix4();
  const triangle = new Triangle();
  const point = new Vector3();
  const normal = new Vector3();
  for (const mesh of surfaces) {
    local.multiplyMatrices(toRoot, mesh.matrixWorld);
    const geometry = mesh.geometry.clone().applyMatrix4(local);
    geometry.computeBoundingBox();
    const box = geometry.boundingBox;
    const position = geometry.getAttribute("position");
    const index = geometry.index;
    const count = index ? index.count : position.count;
    const close = wanted.map((at, i) => i).filter((i) => box !== null && box.distanceToPoint(wanted[i]) < nearest[i]);
    for (let t = 0; close.length > 0 && t + 2 < count; t += 3) {
      triangle.a.fromBufferAttribute(position, index ? index.getX(t) : t);
      triangle.b.fromBufferAttribute(position, index ? index.getX(t + 1) : t + 1);
      triangle.c.fromBufferAttribute(position, index ? index.getX(t + 2) : t + 2);
      if (triangle.getArea() < 1e-8) continue;
      for (const i of close) {
        triangle.closestPointToPoint(wanted[i], point);
        const distance = point.distanceTo(wanted[i]);
        if (distance >= nearest[i]) continue;
        nearest[i] = distance;
        triangle.getNormal(normal);
        seats[i] = { at: point.clone().addScaledVector(normal, LIFT), normal: normal.clone() };
      }
    }
    geometry.dispose();
  }
  return seats;
}

export function signalMesh(signals: readonly Signal[], surfaces: readonly Mesh[], root: Object3D, material: IndicatorMaterial): { mesh: Mesh; levels: BufferAttribute } {
  const n = signals.length;
  const position = new Float32Array(n * 12);
  const spread = new Float32Array(n * 12);
  const corner = new Float32Array(n * 8);
  const size = new Float32Array(n * 4);
  const index: number[] = [];
  const corners = [-1, -1, 1, -1, 1, 1, -1, 1];
  const across = new Vector3();
  const along = new Vector3();
  seatsOn(surfaces, root, signals).forEach(({ at, normal }, i) => {
    if (normal) {
      across.set(Math.abs(normal.y) > 0.9 ? 1 : 0, Math.abs(normal.y) > 0.9 ? 0 : 1, 0).cross(normal).normalize();
      along.crossVectors(normal, across);
    } else {
      across.set(0, 0, 0);
      along.set(0, 0, 0);
    }
    for (let c = 0; c < 4; c++) {
      const v = i * 4 + c;
      const [cx, cy] = [corners[c * 2], corners[c * 2 + 1]];
      const s = signals[i].size;
      at.toArray(position, v * 3);
      spread.set([(across.x * cx + along.x * cy) * s, (across.y * cx + along.y * cy) * s, (across.z * cx + along.z * cy) * s], v * 3);
      corner.set([cx, cy], v * 2);
      size[v] = s;
    }
    const v = i * 4;
    index.push(v, v + 1, v + 2, v, v + 2, v + 3);
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(position, 3));
  geometry.setAttribute("aSpread", new BufferAttribute(spread, 3));
  geometry.setAttribute("aCorner", new BufferAttribute(corner, 2));
  geometry.setAttribute("aSize", new BufferAttribute(size, 1));
  const levels = new BufferAttribute(new Float32Array(n * 4), 1);
  geometry.setAttribute("aLevel", levels);
  geometry.setIndex(index);
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 9;
  return { mesh, levels };
}
