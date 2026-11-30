import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  CylinderGeometry,
  EdgesGeometry,
  Group,
  Line,
  LineSegments,
  Mesh,
  type MeshLambertMaterial,
  Points,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from "three";
import { ACCENT, INK, crispBlending, lineMaterial, surfaceMaterial, type LineMaterial } from "../../scene/materials";
import type { Beat, BeatContext } from "../../scene/types";
import cityData from "../data/where-sunny-cities.json";
import { cloudCover, cloudGlsl } from "./weather";

export type TierId = "nearby" | "day" | "getaway";

const TIERS: Record<TierId, { radiusKm: number; minSize: number; maxCandidates: number }> = {
  nearby: { radiusKm: 50, minSize: 0, maxCandidates: 60 },
  day: { radiusKm: 300, minSize: 0, maxCandidates: 220 },
  getaway: { radiusKm: 1000, minSize: 1, maxCandidates: 300 },
};

export const KM_PER_UNIT = cityData.kmPerUnit;
export const MAP_RADIUS = 7.2;
export const MAP_TOP = 0.4;
export const tierRadius = (tier: TierId): number => TIERS[tier].radiusKm / KM_PER_UNIT;

const TOP_PLACES = 12;
const RANK_EVERY = 0.9;
const CLOUD_HEIGHT = 3.4;
const SHADOW = { x: 0.45, z: 0.75 } as const;
const PILLAR_MAX = 2.4;

export const weather = {
  frozen: false,
  tier: "getaway" as TierId,
  grid: 0,
  clouds: 1,
};

export function resetWeather(): void {
  weather.frozen = false;
  weather.tier = "getaway";
  weather.grid = 0;
  weather.clouds = 1;
}

interface City {
  x: number;
  z: number;
  size: number;
  banned: boolean;
}

const cities: City[] = cityData.rows.map(([x, z, size, banned]) => ({ x, z, size, banned: banned === 1 }));

function candidatesFor(tier: TierId): number[] {
  const t = TIERS[tier];
  const r = tierRadius(tier);
  const out: number[] = [];
  for (let i = 0; i < cities.length && out.length < t.maxCandidates; i++) {
    const c = cities[i];
    if (!c.banned && c.size >= t.minSize && Math.hypot(c.x, c.z) <= r) out.push(i);
  }
  return out;
}

function scoreAt(c: City, t: number): number {
  let best = 0;
  for (let d = 0; d < 5; d++) best = Math.max(best, 1 - cloudCover(c.x - SHADOW.x, c.z - SHADOW.z, t + d * 1.6) * 0.9);
  return best;
}

function gridPositions(): Float32Array {
  const spacing = Math.sqrt((Math.PI * (MAP_RADIUS - 0.3) ** 2) / cities.length);
  const lattice: { x: number; z: number }[] = [];
  for (let z = -MAP_RADIUS; z <= MAP_RADIUS; z += spacing) {
    for (let x = -MAP_RADIUS; x <= MAP_RADIUS; x += spacing) if (Math.hypot(x, z) < MAP_RADIUS - 0.3) lattice.push({ x, z });
  }
  lattice.length = Math.min(lattice.length, cities.length);
  const order = cities.map((_, i) => i).sort((a, b) => cities[a].z - cities[b].z);
  const out = new Float32Array(cities.length * 3);
  let k = 0;
  while (k < lattice.length) {
    const rowZ = lattice[k].z;
    let end = k;
    while (end < lattice.length && lattice[end].z === rowZ) end++;
    const chunk = order.slice(k, end).sort((a, b) => cities[a].x - cities[b].x);
    chunk.forEach((ci, j) => out.set([lattice[k + j].x, MAP_TOP + 0.02, lattice[k + j].z], ci * 3));
    k = end;
  }
  for (let i = lattice.length; i < order.length; i++) out.set([cities[order[i]].x, MAP_TOP + 0.02, cities[order[i]].z], order[i] * 3);
  return out;
}

const pointVertex =  `
  ${cloudGlsl}
  attribute vec3 aGrid;
  attribute float aSize;
  attribute float aState;
  uniform float uTime;
  uniform float uGrid;
  uniform float uDpr;
  uniform vec2 uShadow;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec3 p = mix(position, aGrid, uGrid);
    float sun = 1.0 - cloudCover(p.xz - uShadow, uTime);
    vec3 lit = mix(vec3(0.5, 0.49, 0.46), vec3(1.0, 0.72, 0.26), sun * sun);
    bool candidate = aState > 0.5 && aState < 1.5;
    vColor = aState > 1.5 ? vec3(0.2) : candidate ? lit : vec3(0.36, 0.35, 0.33);
    vAlpha = candidate ? 1.0 : 0.8;
    gl_PointSize = aSize * uDpr * (candidate ? 1.0 : 0.7);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const pointFragment =  `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 q = gl_PointCoord * 2.0 - 1.0;
    float r = dot(q, q);
    if (r > 1.0) discard;
    gl_FragColor = vec4(vColor, vAlpha * (1.0 - smoothstep(0.55, 1.0, r)));
  }
`;

const cloudVertex =  `
  varying vec2 vMap;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vMap = world.xz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const cloudFragment =  `
  ${cloudGlsl}
  uniform float uTime;
  uniform float uOpacity;
  uniform float uRadius;
  varying vec2 vMap;
  void main() {
    float cover = cloudCover(vMap, uTime);
    float edge = 1.0 - smoothstep(uRadius * 0.8, uRadius, length(vMap));
    gl_FragColor = vec4(vec3(0.82, 0.81, 0.78), cover * 0.3 * uOpacity * edge);
  }
`;

function ringLine(radius: number, material: LineMaterial): Line {
  const points: Vector3[] = [];
  for (let i = 0; i <= 128; i++) {
    const a = (i / 128) * Math.PI * 2;
    points.push(new Vector3(Math.cos(a) * radius, MAP_TOP + 0.015, Math.sin(a) * radius));
  }
  const line = new Line(new BufferGeometry().setFromPoints(points), material);
  line.computeLineDistances();
  return line;
}

function mapSurface(time: { value: number }): Mesh {
  const material = surfaceMaterial(0.27);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vMap;")
      .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvMap = (modelMatrix * vec4(transformed, 1.0)).xz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform float uTime;\nvarying vec2 vMap;\n${cloudGlsl}`)
      .replace(
        "#include <opaque_fragment>",
        `outgoingLight *= 1.0 - 0.72 * cloudCover(vMap - vec2(${SHADOW.x.toFixed(3)}, ${SHADOW.z.toFixed(3)}), uTime);\n#include <opaque_fragment>`,
      );
  };
  const mesh = new Mesh(new CircleGeometry(MAP_RADIUS - 0.02, 128).rotateX(-Math.PI / 2), material);
  mesh.position.y = MAP_TOP + 0.004;
  mesh.receiveShadow = true;
  return mesh;
}

interface Pillar {
  mesh: Mesh;
  place: number;
  next: number;
  height: number;
  target: number;
}

function createPillars(group: Group): Pillar[] {
  const geometry = new BoxGeometry(0.16, 1, 0.16).translate(0, 0.5, 0);
  const edges = new EdgesGeometry(geometry);
  const material = surfaceMaterial(0.8);
  material.color.setRGB(0.95, 0.66, 0.26);
  const lines = lineMaterial({ color: ACCENT, opacity: 0.95 });
  return Array.from({ length: TOP_PLACES }, () => {
    const mesh = new Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.add(new LineSegments(edges, lines));
    mesh.scale.y = 0.001;
    mesh.visible = false;
    group.add(mesh);
    return { mesh, place: -1, next: -1, height: 0, target: 0 };
  });
}

export function mapLayer(ctx: BeatContext): Beat {
  const group = new Group();
  ctx.add(group);
  const time = { value: 0 };
  const dotScale = (): number => ctx.pixelRatio() * Math.min(Math.max(window.innerWidth / 1300, 0.55), 1);

  group.add(mapSurface(time));

  const ringMaterials = new Map<TierId, LineMaterial>();
  for (const tier of Object.keys(TIERS) as TierId[]) {
    const m = lineMaterial({ opacity: 0.3, dash: 0.16 });
    ringMaterials.set(tier, m);
    group.add(ringLine(tierRadius(tier), m));
  }
  group.add(ringLine(MAP_RADIUS - 0.02, lineMaterial({ opacity: 0.5 })));

  const pinMaterial = surfaceMaterial(0.9) as MeshLambertMaterial;
  pinMaterial.color.setRGB(1, 0.75, 0.35);
  const pin = new Mesh(new CylinderGeometry(0.025, 0.025, 0.7, 8).translate(0, 0.35, 0), pinMaterial);
  pin.add(new Mesh(new SphereGeometry(0.09, 16, 12).translate(0, 0.72, 0), pinMaterial));
  pin.position.y = MAP_TOP;
  pin.castShadow = true;
  group.add(pin);

  const geometry = new BufferGeometry();
  const positions = new Float32Array(cities.length * 3);
  const sizes = new Float32Array(cities.length);
  const state = new Float32Array(cities.length);
  cities.forEach((c, i) => {
    positions.set([c.x, MAP_TOP + 0.02, c.z], i * 3);
    sizes[i] = [3.2, 4.4, 5.8, 7.5][c.size] ?? 3.2;
  });
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("aGrid", new BufferAttribute(gridPositions(), 3));
  geometry.setAttribute("aSize", new BufferAttribute(sizes, 1));
  geometry.setAttribute("aState", new BufferAttribute(state, 1));
  const pointMaterial = new ShaderMaterial({
    vertexShader: pointVertex,
    fragmentShader: pointFragment,
    uniforms: { uTime: time, uGrid: { value: 0 }, uDpr: { value: dotScale() }, uShadow: { value: [SHADOW.x, SHADOW.z] } },
  });
  crispBlending(pointMaterial, false);
  const points = new Points(geometry, pointMaterial);
  points.frustumCulled = false;
  group.add(points);

  const cloudMaterial = new ShaderMaterial({
    vertexShader: cloudVertex,
    fragmentShader: cloudFragment,
    uniforms: { uTime: time, uOpacity: { value: 1 }, uRadius: { value: MAP_RADIUS + 1.5 } },
    transparent: true,
    depthWrite: false,
  });
  const cloudLayer = new Mesh(new CircleGeometry(MAP_RADIUS + 1.5, 96).rotateX(-Math.PI / 2), cloudMaterial);
  cloudLayer.position.y = CLOUD_HEIGHT;
  cloudLayer.renderOrder = 8;
  group.add(cloudLayer);

  const pillars = createPillars(group);
  let candidates: number[] = [];
  let tier: TierId | null = null;
  let sinceRank = RANK_EVERY;

  function setTier(next: TierId): void {
    tier = next;
    candidates = candidatesFor(next);
    state.fill(0);
    cities.forEach((c, i) => c.banned && (state[i] = 2));
    for (const i of candidates) state[i] = 1;
    geometry.attributes.aState.needsUpdate = true;
    for (const [id, m] of ringMaterials) {
      const on = id === next;
      m.uniforms.uColor.value.copy(on ? ACCENT : INK);
      m.uniforms.uOpacity.value = on ? 0.9 : 0.28;
      m.uniforms.uDash.value = on ? 0 : 0.16;
    }
    sinceRank = RANK_EVERY;
  }

  function rank(): void {
    const top = candidates
      .map((i) => ({ i, score: scoreAt(cities[i], time.value) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, TOP_PLACES);
    const wanted = new Map(top.map((t) => [t.i, t.score]));
    const free = pillars.filter((p) => !wanted.has(p.place));
    for (const p of pillars) {
      const score = wanted.get(p.place);
      if (score === undefined) continue;
      p.target = score;
      p.next = -1;
      wanted.delete(p.place);
    }
    for (const [i, score] of wanted) {
      const p = free.shift();
      if (!p) break;
      p.next = i;
      p.target = score;
    }
    for (const p of free) {
      p.next = -1;
      p.target = 0;
    }
  }

  return {
    update(dt) {
      if (weather.tier !== tier) setTier(weather.tier);
      if (!weather.frozen) time.value += dt;
      pointMaterial.uniforms.uDpr.value = dotScale();
      const k = 1 - Math.exp(-dt * 3);
      pointMaterial.uniforms.uGrid.value += (weather.grid - pointMaterial.uniforms.uGrid.value) * k;
      cloudMaterial.uniforms.uOpacity.value += (weather.clouds - cloudMaterial.uniforms.uOpacity.value) * k;

      sinceRank += dt;
      if (sinceRank >= RANK_EVERY) {
        sinceRank = 0;
        rank();
      }
      for (const p of pillars) {
        const moving = p.next !== -1 && p.next !== p.place;
        const goal = moving || p.place === -1 ? 0 : p.target;
        p.height += (goal * PILLAR_MAX - p.height) * (1 - Math.exp(-dt * 4));
        if (moving && p.height < 0.03) {
          p.place = p.next;
          p.next = -1;
          const c = cities[p.place];
          p.mesh.position.set(c.x, MAP_TOP, c.z);
        }
        if (p.next === -1 && p.target === 0 && p.height < 0.03) p.place = -1;
        p.mesh.visible = p.place !== -1 && p.height > 0.01;
        p.mesh.scale.y = Math.max(p.height, 0.001);
      }
    },
    dispose() {},
  };
}
