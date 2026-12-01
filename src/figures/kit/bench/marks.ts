import { BufferAttribute, BufferGeometry, Float32BufferAttribute, Line, LineSegments, Points, ShaderMaterial, Vector3 } from "three";
import { crispBlending, lineMaterial, type LineMaterial, type LineOptions } from "../../../scene/materials";

const dotVertex = `
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aAlpha;
  attribute float aRing;
  uniform float uDpr;
  uniform float uScale;
  uniform float uSphere;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vRing;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float facing = 1.0;
    if (uSphere > 0.5) {
      vec3 n = normalize(normalMatrix * normalize(position));
      facing = smoothstep(0.0, 0.18, dot(n, normalize(-mv.xyz)));
    }
    vColor = aColor;
    vAlpha = aAlpha * facing;
    vRing = aRing;
    gl_PointSize = aSize * uDpr * uScale * mix(0.6, 1.0, facing);
    gl_Position = projectionMatrix * mv;
    if (vAlpha <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }
`;

const dotFragment = `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vRing;
  void main() {
    vec2 q = gl_PointCoord * 2.0 - 1.0;
    float r = length(q);
    float aa = fwidth(r);
    float disc = 1.0 - smoothstep(1.0 - aa * 1.5, 1.0, r);
    float ring = disc * smoothstep(0.52 - aa, 0.52 + aa, r);
    float a = mix(disc, ring, vRing) * vAlpha;
    if (a <= 0.0) discard;
    gl_FragColor = vec4(vColor, a);
  }
`;

export interface DotStyle {
  color: Vector3;
  size: number;
  alpha?: number;
  ring?: boolean;
}

export interface Dots {
  readonly object: Points;
  readonly count: number;
  setScale(scale: number): void;
  setDpr(dpr: number): void;
  place(index: number, position: Vector3): void;
  style(index: number, style: DotStyle): void;
  commit(): void;
}

export function createDots(count: number, options: { onSphere?: boolean } = {}): Dots {
  const geometry = new BufferGeometry();
  const position = new BufferAttribute(new Float32Array(count * 3), 3);
  const color = new BufferAttribute(new Float32Array(count * 3), 3);
  const size = new BufferAttribute(new Float32Array(count), 1);
  const alpha = new BufferAttribute(new Float32Array(count), 1);
  const ring = new BufferAttribute(new Float32Array(count), 1);
  geometry.setAttribute("position", position);
  geometry.setAttribute("aColor", color);
  geometry.setAttribute("aSize", size);
  geometry.setAttribute("aAlpha", alpha);
  geometry.setAttribute("aRing", ring);
  const material = new ShaderMaterial({
    vertexShader: dotVertex,
    fragmentShader: dotFragment,
    uniforms: { uDpr: { value: 1 }, uScale: { value: 1 }, uSphere: { value: options.onSphere ? 1 : 0 } },
  });
  crispBlending(material, false);
  material.depthTest = !options.onSphere;
  const object = new Points(geometry, material);
  object.frustumCulled = false;
  object.renderOrder = 6;
  let placed = false;
  let styled = false;

  return {
    object,
    count,
    setScale(scale) {
      material.uniforms.uScale.value = scale;
    },
    setDpr(dpr) {
      material.uniforms.uDpr.value = dpr;
    },
    place(index, p) {
      position.setXYZ(index, p.x, p.y, p.z);
      placed = true;
    },
    style(index, s) {
      color.setXYZ(index, s.color.x, s.color.y, s.color.z);
      size.setX(index, s.size);
      alpha.setX(index, s.alpha ?? 1);
      ring.setX(index, s.ring ? 1 : 0);
      styled = true;
    },
    commit() {
      if (placed) position.needsUpdate = true;
      if (styled) {
        color.needsUpdate = true;
        size.needsUpdate = true;
        alpha.needsUpdate = true;
        ring.needsUpdate = true;
      }
      placed = false;
      styled = false;
    },
  };
}

export interface Stroke {
  readonly object: Line;
  readonly material: LineMaterial;
  set(points: readonly Vector3[] | readonly (readonly Vector3[])[]): void;
}

function flatten(points: readonly Vector3[] | readonly (readonly Vector3[])[]): number[] {
  const runs = (points.length > 0 && Array.isArray(points[0]) ? points : [points]) as readonly (readonly Vector3[])[];
  const out: number[] = [];
  for (const run of runs) {
    for (let i = 0; i + 1 < run.length; i++) {
      out.push(run[i].x, run[i].y, run[i].z, run[i + 1].x, run[i + 1].y, run[i + 1].z);
    }
  }
  return out;
}

export function createStroke(options: LineOptions = {}): Stroke {
  const material = lineMaterial(options);
  const object = new LineSegments(new BufferGeometry(), material);
  object.frustumCulled = false;
  return {
    object,
    material,
    set(points) {
      object.geometry.dispose();
      object.geometry = new BufferGeometry();
      object.geometry.setAttribute("position", new Float32BufferAttribute(flatten(points), 3));
      object.computeLineDistances();
    },
  };
}
