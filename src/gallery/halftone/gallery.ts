import {
  Euler,
  Group,
  Mesh,
  NoColorSpace,
  PlaneGeometry,
  Raycaster,
  ShaderMaterial,
  Vector2,
  TextureLoader,
  Vector3,
  type Camera,
  type Object3D,
  type Scene,
  type Texture,
} from "three";
import { printPlaneFragment, sceneVertex, shadowFragment } from "./shaders";

export interface PrintSource {
  src: string;
  aspect: number;
}

export interface ProjectSource {
  prints: readonly PrintSource[];
}

export interface ViewMetrics {
  viewW: number;
  viewH: number;
  wide: boolean;
}

export interface GalleryFrame {
  stop: number;
  time: number;
  animate: boolean;
}

export interface PrintHit {
  project: number;
  print: number;
}

export interface Gallery {
  update(frame: GalleryFrame, view: ViewMetrics): void;
  focusPrint(project: number, print: number): void;
  pick(ndc: Vector2, camera: Camera): PrintHit | null;
  dispose(): void;
}

export const STOP_SPACING = 9;
export const FOCUS_DISTANCE = 6;

interface Pose {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  scale: number;
  develop: number;
  fade: number;
}

interface SatelliteSlot {
  x: number;
  y: number;
  z: number;
  scale: number;
  tilt: number;
}

const SATELLITES: readonly SatelliteSlot[] = [
  { x: -0.95, y: 0.55, z: -2.5, scale: 0.5, tilt: 0.42 },
  { x: 0.98, y: -0.52, z: -0.9, scale: 0.38, tilt: -0.5 },
  { x: 1.05, y: 0.62, z: -3.6, scale: 0.44, tilt: -0.36 },
];

const SHADOW_OFFSET = 0.035;
const SHADOW_GHOST = 0.09;
const BRIGHT_IMAGE_LUMINANCE = 0.55;
const SWAP_SECONDS = 0.9;

interface PrintMesh {
  group: Group;
  bright: boolean;
  material: ShaderMaterial;
  shadowMaterial: ShaderMaterial;
  aspect: number;
  cloudIndex: number;
  linePose: Pose | null;
  swapFrom: Pose | null;
  swapStart: number;
}

interface ProjectRig {
  prints: PrintMesh[];
  focused: number;
  pendingSwap: boolean;
  side: 1 | -1;
  anchorZ: number;
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function rand(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function mixPose(a: Pose, b: Pose, t: number): Pose {
  return {
    x: mix(a.x, b.x, t),
    y: mix(a.y, b.y, t),
    z: mix(a.z, b.z, t),
    rx: mix(a.rx, b.rx, t),
    ry: mix(a.ry, b.ry, t),
    rz: mix(a.rz, b.rz, t),
    scale: mix(a.scale, b.scale, t),
    develop: mix(a.develop, b.develop, t),
    fade: mix(a.fade, b.fade, t),
  };
}

function averageLuminance(image: CanvasImageSource): number {
  const canvas = document.createElement("canvas");
  canvas.width = 24;
  canvas.height = 16;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return 1;
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) {
    sum += (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255;
  }
  return sum / (data.length / 4);
}

const WALL_COLUMNS = 4;
const WALL_DEVELOP = 0.5;
const WALL_TILT = { x: 0.08, y: -0.5 } as const;

function wallPose(print: PrintMesh, count: number, view: ViewMetrics, t: number): Pose {
  const i = print.cloudIndex;
  const rows = Math.ceil(count / WALL_COLUMNS);
  const col = i % WALL_COLUMNS;
  const row = Math.floor(i / WALL_COLUMNS);

  const wallW = view.viewW * (view.wide ? 1.3 : 1.9);
  const cellW = wallW / WALL_COLUMNS;
  const cellH = cellW * 0.7;
  const fit = Math.min(cellH * 0.86, (cellW * 0.86) / print.aspect);

  const tilt = view.wide ? WALL_TILT : { x: 0.25, y: -0.35 };
  const local = new Vector3(
    (col - (WALL_COLUMNS - 1) / 2) * cellW,
    ((rows - 1) / 2 - row) * cellH,
    Math.sin(t * 0.7 + col * 0.8 + row * 1.3) * 0.12,
  ).applyEuler(new Euler(tilt.x, tilt.y, 0));

  const center = view.wide
    ? new Vector3(view.viewW * 0.68, view.viewH * 0.02, -FOCUS_DISTANCE - 1.2)
    : new Vector3(view.viewW * 0.2, view.viewH * 0.24, -FOCUS_DISTANCE - 2.5);

  return {
    x: center.x + local.x,
    y: center.y + local.y,
    z: center.z + local.z,
    rx: tilt.x + Math.sin(t * 0.7 + col * 0.8 + row * 1.3) * 0.04,
    ry: tilt.y + Math.cos(t * 0.6 + row) * 0.03,
    rz: (rand(i + 80) - 0.5) * 0.05,
    scale: fit,
    develop: WALL_DEVELOP,
    fade: 1,
  };
}

export function createGallery(scene: Scene, projects: readonly ProjectSource[], maxAnisotropy: number): Gallery {
  const plane = new PlaneGeometry(1, 1);
  const loader = new TextureLoader();
  const textures: Texture[] = [];
  let printCount = 0;

  function createPrint(source: PrintSource): PrintMesh {
    const material = new ShaderMaterial({
      vertexShader: sceneVertex,
      fragmentShader: printPlaneFragment,
      uniforms: {
        uMap: { value: null },
        uHasMap: { value: 0 },
        uDevelop: { value: 0 },
        uAspect: { value: source.aspect },
        uFade: { value: 1 },
        uInvert: { value: 0 },
      },
    });
    const shadowMaterial = new ShaderMaterial({
      vertexShader: sceneVertex,
      fragmentShader: shadowFragment,
      uniforms: { uStrength: { value: SHADOW_GHOST }, uFade: { value: 1 } },
    });

    const image = new Mesh(plane, material);
    image.scale.set(source.aspect, 1, 1);
    const shadow = new Mesh(plane, shadowMaterial);
    shadow.scale.set(source.aspect, 1, 1);
    shadow.position.set(SHADOW_OFFSET, -SHADOW_OFFSET, -0.02);

    const group = new Group();
    group.add(shadow, image);
    scene.add(group);

    const print: PrintMesh = {
      group,
      material,
      shadowMaterial,
      bright: false,
      aspect: source.aspect,
      cloudIndex: printCount++,
      linePose: null,
      swapFrom: null,
      swapStart: 0,
    };
    loader.load(
      source.src,
      (texture) => {
        texture.colorSpace = NoColorSpace;
        texture.anisotropy = maxAnisotropy;
        textures.push(texture);
        material.uniforms.uMap.value = texture;
        material.uniforms.uHasMap.value = 1;
        print.bright = averageLuminance(texture.image as CanvasImageSource) > BRIGHT_IMAGE_LUMINANCE;
      },
      undefined,
      () => {
        material.uniforms.uHasMap.value = 0;
      },
    );

    return print;
  }

  const rigs: ProjectRig[] = projects.map((project, index) => ({
    prints: project.prints.slice(0, 1 + SATELLITES.length).map(createPrint),
    focused: 0,
    pendingSwap: false,
    side: index % 2 === 0 ? 1 : -1,
    anchorZ: -(index + 1) * STOP_SPACING - FOCUS_DISTANCE,
  }));

  function mainHeight(print: PrintMesh, view: ViewMetrics): number {
    const maxW = view.viewW * (view.wide ? 0.52 : 0.9);
    const maxH = view.viewH * (view.wide ? 0.6 : 0.42);
    return Math.min(maxH, maxW / print.aspect);
  }

  function linePoses(rig: ProjectRig, index: number, frame: GalleryFrame, view: ViewMetrics): Pose[] {
    const a = frame.stop - (index + 1); 
    const focus = 1 - smoothstep(0, 0.6, Math.abs(a));
    const fade = smoothstep(-0.95, -0.55, a) * (1 - smoothstep(0.7, 1.1, a));
    const t = frame.animate ? frame.time : 0;
    const height = mainHeight(rig.prints[rig.focused], view);
    const mainWidth = height * rig.prints[rig.focused].aspect;
    const s = rig.side;

    const focusX = view.wide ? s * view.viewW * 0.14 : 0;
    const focusY = view.wide ? view.viewH * 0.07 : view.viewH * 0.12;
    const restX = a < 0 ? s * view.viewW * 0.62 : -s * view.viewW * 0.7;
    const restY = a < 0 ? -view.viewH * 0.06 : view.viewH * 0.3;
    const restRotY = a < 0 ? -s * 0.8 : s * 0.7;

    const main: Pose = {
      x: mix(restX, focusX, focus),
      y: mix(restY, focusY, focus) + Math.sin(t * 0.6 + index) * 0.03,
      z: rig.anchorZ,
      rx: mix(0.05, 0, focus),
      ry: mix(restRotY, 0, focus),
      rz: mix(s * 0.05, 0, focus),
      scale: height * mix(0.82, 1, focus),
      develop: smoothstep(0.62, 0.97, focus),
      fade,
    };

    const satellite = (i: number): Pose => {
      const slot = SATELLITES[i];
      const bob = Math.sin(t * 0.5 + i * 1.7 + index) * 0.06;
      return {
        x: focusX + slot.x * s * (mainWidth * 0.5 + height * 0.75),
        y: focusY + slot.y * height + bob,
        z: rig.anchorZ + slot.z,
        rx: bob * 0.5,
        ry: slot.tilt * s + (1 - focus) * -s * 0.4,
        rz: slot.tilt * 0.08,
        scale: height * slot.scale,
        develop: 0.5,
        fade,
      };
    };

    const n = rig.prints.length;
    return rig.prints.map((_, i) => {
      const role = (i - rig.focused + n) % n;
      return role === 0 ? main : satellite(role - 1);
    });
  }

  function swapped(print: PrintMesh, target: Pose, frame: GalleryFrame): Pose {
    if (!print.swapFrom || !frame.animate) return target;
    const p = Math.min((frame.time - print.swapStart) / SWAP_SECONDS, 1);
    if (p >= 1) {
      print.swapFrom = null;
      return target;
    }
    const eased = 1 - Math.pow(1 - p, 3);
    const lifted = mixPose(print.swapFrom, target, eased);
    return { ...lifted, z: lifted.z + Math.sin(p * Math.PI) * 0.8 };
  }

  function apply(print: PrintMesh, pose: Pose, negative: boolean): void {
    print.group.visible = pose.fade > 0.001;
    if (!print.group.visible) return;
    print.group.position.set(pose.x, pose.y, pose.z);
    print.group.rotation.set(pose.rx, pose.ry, pose.rz);
    print.group.scale.setScalar(pose.scale);
    print.material.uniforms.uDevelop.value = pose.develop;
    print.material.uniforms.uInvert.value = negative && print.bright ? 1 : 0;
    print.material.uniforms.uFade.value = pose.fade;
    print.shadowMaterial.uniforms.uFade.value = pose.fade;
  }

  function update(frame: GalleryFrame, view: ViewMetrics): void {
    const t = frame.animate ? frame.time : 0;
    const cloud = 1 - smoothstep(0.02, 0.9, frame.stop);

    rigs.forEach((rig, index) => {
      if (rig.prints.length === 0) return;
      if (rig.pendingSwap) {
        rig.pendingSwap = false;
        rig.prints.forEach((print) => {
          print.swapFrom = print.linePose;
          print.swapStart = frame.time;
        });
      }
      const line = linePoses(rig, index, frame, view);
      rig.prints.forEach((print, i) => {
        const onLine = swapped(print, line[i], frame);
        print.linePose = onLine;
        const pose = cloud > 0.001 ? mixPose(onLine, wallPose(print, printCount, view, t), cloud) : onLine;
        apply(print, pose, cloud < 0.5);
      });
    });
  }

  function focusPrint(project: number, print: number): void {
    const rig = rigs[project];
    if (!rig || print < 0 || print >= rig.prints.length || print === rig.focused) return;
    rig.focused = print;
    rig.pendingSwap = true;
  }

  const raycaster = new Raycaster();
  const pickable = new Map<Object3D, PrintHit>();
  rigs.forEach((rig, project) =>
    rig.prints.forEach((p, print) => pickable.set(p.group.children[1], { project, print })),
  );

  function pick(ndc: Vector2, camera: Camera): PrintHit | null {
    raycaster.setFromCamera(ndc, camera);
    const targets = Array.from(pickable.keys()).filter((mesh) => mesh.parent?.visible);
    const hit = raycaster.intersectObjects(targets, false)[0];
    return hit ? (pickable.get(hit.object) ?? null) : null;
  }

  function dispose(): void {
    plane.dispose();
    textures.forEach((texture) => texture.dispose());
    rigs.forEach((rig) =>
      rig.prints.forEach((print) => {
        print.material.dispose();
        print.shadowMaterial.dispose();
      }),
    );
  }

  return { update, focusPrint, pick, dispose };
}
