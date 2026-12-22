
import {
  AmbientLight,
  BackSide,
  BoxGeometry,
  DirectionalLight,
  SpotLight,
  DoubleSide,
  Group,
  LineSegments,
  Mesh,
  PlaneGeometry,
  PointLight,
  Scene,
  Shape,
  ShapeGeometry,
  Path,
  BufferGeometry,
  Float32BufferAttribute,
  EdgesGeometry,
  Vector3,
  type MeshLambertMaterial,
} from "three";
import { lineMaterial, surfaceMaterial } from "./materials";
import type { ChamberSpec, SceneSpec } from "./types";

const BOARD = 60;
const BOARD_FADE = { from: 20, to: 46 } as const;
const MARK_STEP = 2;
const MARK_SIZE = 0.07;
const MARK_RADIUS = 9;
export const LAMP_POWER = 3.8;

export interface World {
  scene: Scene;
  root: Group;
  cursorLight: PointLight;
  lamp: SpotLight;
  chambers: { spec: ChamberSpec; anchor: Vector3 }[];
}

function segments(points: number[]): LineSegments {
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(points, 3));
  const lines = new LineSegments(g, lineMaterial({ opacity: 0.16 }));
  lines.computeLineDistances();
  return lines;
}

function insideTray(x: number, z: number, trays: SceneSpec["trays"]): boolean {
  return (trays ?? []).some((t) => x > t.x - t.w / 2 - 0.2 && x < t.x + t.w / 2 + 0.2 && z > t.z - t.d / 2 - 0.2 && z < t.z + t.d / 2 + 0.2);
}

function boardMaterial(): MeshLambertMaterial {
  const material = surfaceMaterial(0.055);
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vBoard;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvBoard = position.xz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vBoard;")
      .replace("#include <opaque_fragment>", `outgoingLight *= 1.0 - smoothstep(${BOARD_FADE.from.toFixed(1)}, ${BOARD_FADE.to.toFixed(1)}, length(vBoard));\n#include <opaque_fragment>`);
  };
  return material;
}

function board(root: Group, trays: SceneSpec["trays"]): void {
  const shape = new Shape();
  shape.moveTo(-BOARD, -BOARD);
  shape.lineTo(BOARD, -BOARD);
  shape.lineTo(BOARD, BOARD);
  shape.lineTo(-BOARD, BOARD);
  shape.lineTo(-BOARD, -BOARD);
  for (const t of trays ?? []) {
    const hole = new Path();
    hole.moveTo(t.x - t.w / 2, -(t.z - t.d / 2));
    hole.lineTo(t.x - t.w / 2, -(t.z + t.d / 2));
    hole.lineTo(t.x + t.w / 2, -(t.z + t.d / 2));
    hole.lineTo(t.x + t.w / 2, -(t.z - t.d / 2));
    hole.lineTo(t.x - t.w / 2, -(t.z - t.d / 2));
    shape.holes.push(hole);
  }
  const geometry = new ShapeGeometry(shape);
  geometry.rotateX(-Math.PI / 2);
  const top = new Mesh(geometry, boardMaterial());
  top.receiveShadow = true;
  root.add(top);

  const marks: number[] = [];
  for (let x = -MARK_RADIUS; x <= MARK_RADIUS; x += MARK_STEP) {
    for (let z = -MARK_RADIUS; z <= MARK_RADIUS; z += MARK_STEP) {
      if (insideTray(x, z, trays) || Math.hypot(x, z) > MARK_RADIUS) continue;
      marks.push(x - MARK_SIZE, 0.003, z, x + MARK_SIZE, 0.003, z, x, 0.003, z - MARK_SIZE, x, 0.003, z + MARK_SIZE);
    }
  }
  root.add(segments(marks));

  for (const t of trays ?? []) {
    const floor = new Mesh(new PlaneGeometry(t.w, t.d).rotateX(-Math.PI / 2), surfaceMaterial(0.16));
    floor.position.set(t.x, -t.depth + 0.004, t.z);
    floor.receiveShadow = true;
    root.add(floor);
    const wallMaterial = surfaceMaterial(0.24);
    wallMaterial.side = BackSide; 
    const walls = new Mesh(new BoxGeometry(t.w, t.depth, t.d), wallMaterial);
    walls.position.set(t.x, -t.depth / 2, t.z);
    walls.receiveShadow = true;
    root.add(walls);
    const rim = new LineSegments(new EdgesGeometry(new BoxGeometry(t.w, t.depth, t.d)), lineMaterial({ opacity: 0.5 }));
    rim.position.copy(walls.position);
    root.add(rim);
  }
}

function chamber(root: Group, spec: ChamberSpec): Vector3 {
  const [w, h, d] = spec.size;
  const geometry = new BoxGeometry(w, h, d);
  const glassMaterial = surfaceMaterial(0.5, 0.05);
  glassMaterial.side = DoubleSide;
  const glass = new Mesh(geometry, glassMaterial);
  glass.position.set(...spec.center);
  glass.renderOrder = 5;
  const edges = new LineSegments(new EdgesGeometry(geometry), lineMaterial({ opacity: 0.4 }));
  edges.computeLineDistances();
  glass.add(edges);
  root.add(glass);
  const [cx, , cz] = spec.center;
  const ticks: number[] = [];
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    const x = cx + (sx * w) / 2;
    const z = cz + (sz * d) / 2;
    ticks.push(x, 0.004, z, x + sx * 0.5, 0.004, z, x, 0.004, z, x, 0.004, z + sz * 0.5);
  }
  const tickLines = segments(ticks);
  tickLines.material = lineMaterial({ opacity: 0.6 });
  root.add(tickLines);
  return new Vector3(spec.center[0] - w / 2, spec.center[1] + h / 2, spec.center[2] - d / 2);
}

export function createWorld(spec: SceneSpec): World {
  const scene = new Scene();
  const root = new Group();
  scene.add(root);

  scene.add(new AmbientLight(0xffffff, 0.16));
  const lamp: NonNullable<SceneSpec["lamp"]> = spec.lamp ?? { position: [-5, 23, 8], target: [0, 0, -0.8], angle: 0.4 };
  const key = new SpotLight(0xffffff, lamp.power ?? LAMP_POWER, 0, lamp.angle, 1, 0);
  key.position.set(...lamp.position);
  key.target.position.set(...lamp.target);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.near = 5;
  key.shadow.camera.far = 60;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  key.shadow.radius = 4;
  scene.add(key, key.target);
  const fill = new DirectionalLight(0xffffff, 0.22);
  fill.position.set(12, 7, -6);
  const front = new DirectionalLight(0xffffff, 0.7);
  front.position.set(-3, 5, 16);
  scene.add(fill, front);

  const cursorLight = new PointLight(0xffffff, 0, 9, 1.6);
  cursorLight.position.set(0, 2, 0);
  scene.add(cursorLight);

  board(root, spec.trays);
  const chambers = spec.chambers.map((c) => ({ spec: c, anchor: chamber(root, c) }));
  return { scene, root, cursorLight, lamp: key, chambers };
}
