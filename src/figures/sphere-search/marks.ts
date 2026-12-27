import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Points, ShaderMaterial, Vector3 } from "three";
import { crispBlending, INK } from "../../scene/materials";
import { toVector } from "./geometry.ts";
import { CHECKED, EXTRA, MISSED, OUTSIDE, RETURNED } from "./run.ts";
import type { LatLon } from "./search.ts";

export const WRONG = new Vector3(0.949, 0.545, 0.51);
const BRIGHT = new Vector3(1, 0.98, 0.94);
const DOT_R = 1.007;

const DISC = 0;
const RING = 1;
const CROSS = 2;
const SQUARE = 3;

interface Mark {
  readonly color: Vector3;
  readonly size: number;
  readonly alpha: number;
  readonly shape: number;
}

const LOOKS: Record<number, Mark> = {
  [OUTSIDE]: { color: INK, size: 2, alpha: 0.42, shape: DISC },
  [CHECKED]: { color: INK, size: 6, alpha: 0.75, shape: CROSS },
  [RETURNED]: { color: BRIGHT, size: 4.4, alpha: 1, shape: DISC },
  [MISSED]: { color: WRONG, size: 9, alpha: 1, shape: RING },
  [EXTRA]: { color: WRONG, size: 6.5, alpha: 1, shape: SQUARE },
};
const STATES = [OUTSIDE, CHECKED, RETURNED, MISSED, EXTRA];

const vertex = `
  attribute float aState;
  uniform vec3 uColor[${STATES.length}];
  uniform vec3 uLook[${STATES.length}];
  uniform float uFrom;
  uniform float uTo;
  uniform float uDpr;
  uniform float uScale;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vShape;
  void main() {
    int state = int(aState + 0.5);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vec3 n = normalize(normalMatrix * normalize(position));
    float facing = smoothstep(0.0, 0.18, dot(n, normalize(-mv.xyz)));
    vColor = uColor[state];
    vAlpha = uLook[state].y * facing;
    vShape = uLook[state].z;
    gl_PointSize = uLook[state].x * uDpr * uScale * mix(0.6, 1.0, facing);
    gl_Position = projectionMatrix * mv;
    if (vAlpha <= 0.0 || aState < uFrom || aState > uTo) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }
`;

const fragment = `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vShape;
  void main() {
    vec2 q = gl_PointCoord * 2.0 - 1.0;
    float r = length(q);
    float aa = fwidth(q.x);
    float disc = 1.0 - smoothstep(1.0 - aa * 1.5, 1.0, r);
    float a = disc;
    if (vShape > 2.5) a = 1.0 - smoothstep(0.86 - aa, 0.86, max(abs(q.x), abs(q.y)));
    else if (vShape > 1.5) {
      float arm = min(abs(q.x - q.y), abs(q.x + q.y)) * 0.7071;
      a = (1.0 - smoothstep(aa * 0.7, aa * 1.7, arm)) * (1.0 - smoothstep(0.9, 1.0, max(abs(q.x), abs(q.y))));
    } else if (vShape > 0.5) a = disc * smoothstep(0.56 - aa, 0.56 + aa, r);
    a *= vAlpha;
    if (a <= 0.0) discard;
    gl_FragColor = vec4(vColor, a);
  }
`;

function layer(geometry: BufferGeometry, from: number, to: number, order: number): Points<BufferGeometry, ShaderMaterial> {
  const material = new ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: {
      uColor: { value: STATES.map((state) => LOOKS[state].color) },
      uLook: { value: STATES.map((state) => new Vector3(LOOKS[state].size, LOOKS[state].alpha, LOOKS[state].shape)) },
      uFrom: { value: from - 0.5 },
      uTo: { value: to + 0.5 },
      uDpr: { value: 1 },
      uScale: { value: 1 },
    },
  });
  crispBlending(material, false);
  material.depthTest = false;
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = order;
  return points;
}

export interface Marks {
  readonly objects: readonly Points[];
  show(states: Uint8Array): void;
  setDpr(dpr: number): void;
  setScale(scale: number): void;
}

export function createMarks(places: readonly LatLon[]): Marks {
  const position = new BufferAttribute(new Float32Array(places.length * 3), 3);
  const state = new BufferAttribute(new Float32Array(places.length), 1);
  state.setUsage(DynamicDrawUsage);
  const at = new Vector3();
  places.forEach(({ lat, lon }, i) => {
    toVector(lat, lon, DOT_R, at);
    position.setXYZ(i, at.x, at.y, at.z);
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", position);
  geometry.setAttribute("aState", state);
  const layers = [layer(geometry, OUTSIDE, RETURNED, 6), layer(geometry, MISSED, EXTRA, 7)];

  return {
    objects: layers,
    show(states) {
      state.array.set(states);
      state.needsUpdate = true;
    },
    setDpr(dpr) {
      for (const { material } of layers) material.uniforms.uDpr.value = dpr;
    },
    setScale(scale) {
      for (const { material } of layers) material.uniforms.uScale.value = scale;
    },
  };
}
