import { Mesh, SphereGeometry, Vector3 } from "three";
import { surfaceMaterial } from "../../scene/materials";
import { angular } from "./geometry.ts";
import type { Box, LatLon } from "./search.ts";

const RAD = Math.PI / 180;
const BOX_LIFT = 0.24;
const CAP_LIFT = 0.28;

const DECLARE = `#include <common>
uniform vec3 uOrigin;
uniform float uCos;
uniform vec4 uBox;
uniform float uWraps;
varying vec3 vSphere;
float insideBox(vec3 n) {
  float soft = 0.004;
  float lat = asin(clamp(n.y, -1.0, 1.0));
  float gap = abs(atan(n.x, n.z) - uBox.w);
  if (uWraps > 0.5 && gap > PI) gap = 2.0 * PI - gap;
  float rows = smoothstep(uBox.x - soft, uBox.x + soft, lat) * (1.0 - smoothstep(uBox.y - soft, uBox.y + soft, lat));
  return rows * (1.0 - smoothstep(uBox.z - soft, uBox.z + soft, gap));
}`;

const SHADE = `#include <color_fragment>
vec3 ground = normalize(vSphere);
float box = insideBox(ground);
float cap = smoothstep(uCos - 0.0015, uCos + 0.0015, dot(ground, uOrigin));
diffuseColor.rgb *= 1.0 + box * ${BOX_LIFT.toFixed(2)} + box * cap * ${CAP_LIFT.toFixed(2)};`;

export interface Surface {
  readonly mesh: Mesh;
  show(origin: LatLon, up: Vector3, radiusKm: number, box: Box, wraps: boolean): void;
}

export function createSurface(): Surface {
  const uniforms = {
    uOrigin: { value: new Vector3(0, 0, 1) },
    uCos: { value: 1 },
    uBox: { value: [0, 0, -1, 0] },
    uWraps: { value: 1 },
  };
  const material = surfaceMaterial(0.22);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vSphere;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSphere = position;");
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", DECLARE).replace("#include <color_fragment>", SHADE);
  };

  return {
    mesh: new Mesh(new SphereGeometry(1, 96, 64), material),
    show(origin, up, radiusKm, box, wraps) {
      uniforms.uOrigin.value.copy(up);
      uniforms.uCos.value = Math.cos(angular(radiusKm));
      const half = Number.isFinite(box.dLon) ? box.dLon * RAD : -1;
      const edge = (lat: number) => (Math.abs(lat) >= 90 ? Math.sign(lat) * 2 : lat * RAD);
      uniforms.uBox.value = [edge(box.minLat), edge(box.maxLat), half, origin.lon * RAD];
      uniforms.uWraps.value = wraps ? 1 : 0;
    },
  };
}
