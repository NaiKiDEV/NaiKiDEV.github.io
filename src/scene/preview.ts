
import {
  Box3,
  BoxGeometry,
  BufferGeometry,
  EdgesGeometry,
  Euler,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  LineSegments,
  Matrix4,
  Mesh,
  NoBlending,
  NoColorSpace,
  PlaneGeometry,
  Quaternion,
  Shape,
  ShaderMaterial,
  TextureLoader,
  Vector2,
  Vector3,
  type MeshLambertMaterial,
  type Texture,
} from "three";
import { lineMaterial, surfaceMaterial, type LineMaterial } from "./materials";
import { screenFragment, screenVertex } from "./shaders";
import type { PreviewSpec, ShotData } from "./types";

export interface PreviewHandle {
  readonly group: Group;
  readonly count: number;
  open(index: number): void;
  show(index: number): void;
  close(): void;
  isOpen(): boolean;
  current(): number;
  bounds(target: Box3): Box3;
  facing(target: Vector3): Vector3;
  update(dt: number): void;
  dispose(): void;
}

const APPEAR_SECONDS = 0.55;
const APPEAR_SECONDS_REDUCED = 0.2;
const DEVELOP_SECONDS = 0.9;
const UNDEVELOP_SECONDS = 0.22;
const HOLD_SECONDS = 0.4;
const HOLD_AFTER_SWAP_SECONDS = 0.1;
const RISE = 0.3;
const START_SCALE = 0.93;
const SCREEN_RENDER_ORDER = 1000;
const LOD_BIAS = -0.5;
const BRIGHT_IMAGE_LUMINANCE = 0.55;
const KEYLINE_OPACITY = 0.9;
const DETAIL_OPACITY = 0.55;

const DEVICES = {
  window: { side: 0.013, top: 0.042, depth: 0.022, corner: 0, cells: 46, tone: 0.2 },
  phone: { side: 0.055, top: 0.055, depth: 0.075, corner: 0.17, cells: 26, tone: 0.16 },
} as const;

interface DeviceSize {
  w: number;
  h: number;
  side: number;
  top: number;
  depth: number;
  corner: number;
}

interface Device {
  body: Group;
  base: Group;
  size: DeviceSize;
  surfaces: MeshLambertMaterial[];
  lines: { material: LineMaterial; opacity: number }[];
  bodyBox: Box3;
  baseBox: Box3;
}

interface Slot {
  state: "idle" | "loading" | "ready" | "failed";
  texture: Texture | null;
  bright: boolean;
}

function sizeFor(kind: PreviewSpec["device"], width: number, aspect: number): DeviceSize {
  const d = DEVICES[kind];
  return { w: width, h: width / aspect, side: width * d.side, top: width * d.top, depth: width * d.depth, corner: width * d.corner };
}

function segments(points: readonly number[], material: LineMaterial): LineSegments {
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(points, 3));
  const lines = new LineSegments(g, material);
  lines.computeLineDistances();
  return lines;
}

function rectLoop(x0: number, y0: number, x1: number, y1: number, z: number): number[] {
  return [x0, y0, z, x1, y0, z, x1, y0, z, x1, y1, z, x1, y1, z, x0, y1, z, x0, y1, z, x0, y0, z];
}

function circleLoop(cx: number, cy: number, r: number, z: number, n = 16): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const b = ((i + 1) / n) * Math.PI * 2;
    out.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r, z, cx + Math.cos(b) * r, cy + Math.sin(b) * r, z);
  }
  return out;
}

function roundedRect(w: number, h: number, r: number): Shape {
  const [x0, y0, x1, y1] = [-w / 2, -h / 2, w / 2, h / 2];
  const s = new Shape();
  s.moveTo(x0 + r, y0);
  s.lineTo(x1 - r, y0);
  s.quadraticCurveTo(x1, y0, x1, y0 + r);
  s.lineTo(x1, y1 - r);
  s.quadraticCurveTo(x1, y1, x1 - r, y1);
  s.lineTo(x0 + r, y1);
  s.quadraticCurveTo(x0, y1, x0, y1 - r);
  s.lineTo(x0, y0 + r);
  s.quadraticCurveTo(x0, y0, x0 + r, y0);
  return s;
}

function roundedLoop(w: number, h: number, r: number, z: number): number[] {
  const pts = roundedRect(w, h, r).getPoints(6);
  const out: number[] = [];
  for (let i = 0; i < pts.length - 1; i++) out.push(pts[i].x, pts[i].y, z, pts[i + 1].x, pts[i + 1].y, z);
  return out;
}

function screenMaterial(): ShaderMaterial {
  const material = new ShaderMaterial({
    vertexShader: screenVertex,
    fragmentShader: screenFragment,
    uniforms: {
      uMap: { value: null },
      uHasMap: { value: 0 },
      uInvert: { value: 0 },
      uDevelop: { value: 0 },
      uShow: { value: 0 },
      uSize: { value: new Vector2(1, 1) },
      uCell: { value: 0.1 },
      uRadius: { value: 0 },
      uLodBias: { value: LOD_BIAS },
    },
  });
  material.transparent = true;
  material.blending = NoBlending;
  material.depthWrite = true;
  return material;
}

function averageLuminance(image: CanvasImageSource): number {
  const canvas = document.createElement("canvas");
  canvas.width = 24;
  canvas.height = 16;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return 0;
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  } catch {
    return 0;
  }
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) sum += (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255;
  return sum / (data.length / 4);
}

function deviceShell(geometry: BufferGeometry, size: DeviceSize, tone: number, screen: ShaderMaterial): Device {
  const surface = surfaceMaterial(tone);
  const bodyMesh = new Mesh(geometry, surface);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  const outline = lineMaterial({ opacity: KEYLINE_OPACITY });
  bodyMesh.add(segmentsFromEdges(geometry, outline));

  const screenMesh = new Mesh(new PlaneGeometry(size.w, size.h), screen);
  screenMesh.position.z = 0.004;
  screenMesh.renderOrder = SCREEN_RENDER_ORDER;

  const body = new Group();
  body.add(bodyMesh, screenMesh);
  return {
    body,
    base: new Group(),
    size,
    surfaces: [surface],
    lines: [{ material: outline, opacity: KEYLINE_OPACITY }],
    bodyBox: new Box3(),
    baseBox: new Box3(),
  };
}

function segmentsFromEdges(geometry: BufferGeometry, material: LineMaterial): LineSegments {
  const lines = new LineSegments(new EdgesGeometry(geometry, 28), material);
  lines.computeLineDistances();
  return lines;
}

function buildWindow(size: DeviceSize, screen: ShaderMaterial): Device {
  const { w, h, side, top, depth } = size;
  const geometry = new BoxGeometry(w + side * 2, h + side + top, depth).translate(0, (top - side) / 2, -depth / 2);
  const device = deviceShell(geometry, size, DEVICES.window.tone, screen);
  const detail = lineMaterial({ opacity: DETAIL_OPACITY });
  const z = 0.003;
  const barY = h / 2 + top / 2;
  const dotR = top * 0.14;
  const e = side * 0.3;
  const points = [
    ...rectLoop(-w / 2 - e, -h / 2 - e, w / 2 + e, h / 2 + e, z),
    ...[0, 1, 2].flatMap((i) => circleLoop(-w / 2 + top * 0.45 + i * top * 0.5, barY, dotR, z)),
    -w * 0.08, barY, z, w * 0.08, barY, z,
  ];
  device.body.add(segments(points, detail));
  device.lines.push({ material: detail, opacity: DETAIL_OPACITY });
  device.bodyBox.set(new Vector3(-w / 2 - side, -h / 2 - side, -depth), new Vector3(w / 2 + side, h / 2 + top, z));
  return device;
}

function buildPhone(size: DeviceSize, screen: ShaderMaterial, tilt: number): Device {
  const { w, h, side, depth, corner } = size;
  const outerW = w + side * 2;
  const outerH = h + side * 2;
  const geometry = new ExtrudeGeometry(roundedRect(outerW, outerH, corner), { depth, bevelEnabled: false, curveSegments: 10 }).translate(0, 0, -depth);
  const device = deviceShell(geometry, size, DEVICES.phone.tone, screen);
  const detail = lineMaterial({ opacity: DETAIL_OPACITY });
  const z = 0.003;
  const e = side * 0.12;
  const points = [
    ...roundedLoop(w + e * 2, h + e * 2, Math.max(corner - side + e, 0.01), z),
    -w * 0.09, h / 2 + side * 0.5, z, w * 0.09, h / 2 + side * 0.5, z,
    outerW / 2 + 0.002, h * 0.22, -depth * 0.5, outerW / 2 + 0.002, h * 0.36, -depth * 0.5,
  ];
  device.body.add(segments(points, detail));
  device.lines.push({ material: detail, opacity: DETAIL_OPACITY });

  const lean = new Matrix4().makeRotationX(-tilt);
  const foot = new Vector3(0, -outerH / 2, -depth / 2).applyMatrix4(lean);
  const cradleSize = new Vector3(outerW * 0.62, side * 1.6, depth * 3.2);
  const cradleGeometry = new BoxGeometry(cradleSize.x, cradleSize.y, cradleSize.z);
  const cradleSurface = surfaceMaterial(DEVICES.phone.tone * 1.4);
  const cradle = new Mesh(cradleGeometry, cradleSurface);
  cradle.position.set(foot.x, foot.y - cradleSize.y * 0.25, foot.z);
  cradle.castShadow = true;
  cradle.receiveShadow = true;
  const cradleLines = lineMaterial({ opacity: KEYLINE_OPACITY });
  cradle.add(segmentsFromEdges(cradleGeometry, cradleLines));
  device.base.add(cradle);
  device.surfaces.push(cradleSurface);
  device.lines.push({ material: cradleLines, opacity: KEYLINE_OPACITY });

  device.bodyBox.set(new Vector3(-outerW / 2, -outerH / 2, -depth), new Vector3(outerW / 2, outerH / 2, z));
  device.baseBox.setFromCenterAndSize(cradle.position, cradleSize);
  return device;
}

export function createPreview(spec: PreviewSpec, shots: readonly ShotData[], maxAnisotropy: number, reducedMotion: boolean): PreviewHandle {
  const tilt = spec.tilt ?? 0;
  const yaw = spec.rotationY ?? 0;
  const orientation = new Euler(-tilt, yaw, 0, "YXZ");
  const unit = new Vector3(1, 1, 1);
  const placement = new Matrix4().compose(new Vector3(...spec.position), new Quaternion().setFromEuler(new Euler(0, yaw, 0)), unit);
  const placementLeaning = new Matrix4().compose(new Vector3(...spec.position), new Quaternion().setFromEuler(orientation), unit);

  const group = new Group();
  group.name = "preview";
  group.position.set(...spec.position);
  group.rotation.y = yaw;
  group.visible = false;
  const rig = new Group();
  const lean = new Group();
  lean.rotation.x = -tilt;
  rig.add(lean);
  group.add(rig);

  const screen = screenMaterial();
  const scratchBox = new Box3();
  const devices = new Map<string, Device>();
  let device: Device | null = null;

  function deviceFor(aspect: number): Device {
    const key = aspect.toFixed(3);
    const cached = devices.get(key);
    if (cached) return cached;
    const size = sizeFor(spec.device, spec.width, aspect);
    const built = spec.device === "phone" ? buildPhone(size, screen, tilt) : buildWindow(size, screen);
    devices.set(key, built);
    return built;
  }

  function useDevice(index: number): void {
    const shot = shots[index];
    const next = deviceFor(shot.width / shot.height);
    if (next === device) return;
    if (device) {
      lean.remove(device.body);
      rig.remove(device.base);
    }
    device = next;
    lean.add(device.body);
    rig.add(device.base);
    const { w, h, corner, side } = device.size;
    screen.uniforms.uSize.value.set(w, h);
    screen.uniforms.uCell.value = w / DEVICES[spec.device].cells;
    screen.uniforms.uRadius.value = spec.device === "phone" ? Math.max(corner - side, 0) : 0;
  }

  const loader = new TextureLoader();
  const slots: Slot[] = shots.map(() => ({ state: "idle", texture: null, bright: false }));
  let disposed = false;

  function load(index: number): void {
    const slot = slots[index];
    if (!slot || slot.state !== "idle") return;
    slot.state = "loading";
    loader.load(
      shots[index].src,
      (texture) => {
        if (disposed) {
          texture.dispose();
          return;
        }
        texture.colorSpace = NoColorSpace;
        texture.anisotropy = maxAnisotropy;
        texture.generateMipmaps = true;
        texture.minFilter = LinearMipmapLinearFilter;
        texture.magFilter = LinearFilter;
        slot.texture = texture;
        slot.bright = averageLuminance(texture.image as CanvasImageSource) > BRIGHT_IMAGE_LUMINANCE;
        slot.state = "ready";
      },
      undefined,
      (error: unknown) => {
        slot.state = "failed";
        console.error(`The screenshot ${shots[index].src} could not be loaded.`, error);
      },
    );
  }

  const count = shots.length;
  const wrap = (i: number): number => ((Math.round(i) % count) + count) % count;
  let open = false;
  let wanted = 0;
  let shown = -1;
  let appear = 0;
  let develop = 0;
  let held = 0;
  let hold = HOLD_SECONDS;

  function showNow(index: number, swap: boolean): void {
    shown = index;
    develop = 0;
    held = 0;
    hold = swap ? HOLD_AFTER_SWAP_SECONDS : HOLD_SECONDS;
    useDevice(index);
  }

  function syncScreen(): void {
    const slot = slots[shown];
    const ready = slot?.state === "ready";
    screen.uniforms.uMap.value = ready ? slot.texture : null;
    screen.uniforms.uHasMap.value = ready ? 1 : 0;
    screen.uniforms.uInvert.value = ready && slot.bright ? 1 : 0;
    screen.uniforms.uDevelop.value = develop;
    screen.uniforms.uShow.value = appear;
  }

  const approach = (value: number, target: number, step: number): number => (value < target ? Math.min(value + step, target) : Math.max(value - step, target));

  function stepDevelop(dt: number): void {
    if (wanted !== shown) {
      develop = reducedMotion ? 0 : approach(develop, 0, dt / UNDEVELOP_SECONDS);
      if (develop <= 0) showNow(wanted, true);
      return;
    }
    const ready = slots[shown]?.state === "ready";
    held = open && ready && appear >= 1 ? held + dt : 0;
    const target = open && ready && (reducedMotion || held >= hold) ? 1 : 0;
    if (reducedMotion) develop = target;
    else develop = approach(develop, target, dt / (target > develop ? DEVELOP_SECONDS : UNDEVELOP_SECONDS));
  }

  function applyFade(e: number): void {
    if (!device) return;
    const fading = e < 0.999;
    for (const s of device.surfaces) {
      if (s.transparent !== fading) {
        s.transparent = fading;
        s.depthWrite = !fading;
        s.needsUpdate = true;
      }
      s.opacity = e;
    }
    for (const l of device.lines) l.material.uniforms.uOpacity.value = l.opacity * e;
  }

  function update(dt: number): void {
    if (disposed || count === 0 || (!open && appear <= 0.001)) return;
    appear = approach(appear, open ? 1 : 0, dt / (reducedMotion ? APPEAR_SECONDS_REDUCED : APPEAR_SECONDS));
    stepDevelop(dt);
    group.visible = appear > 0.001;
    if (!group.visible) return;
    const settled = slots[shown]?.state === "ready" || slots[shown]?.state === "failed";
    if (open && settled) load(wrap(shown + 1));

    const e = 1 - (1 - appear) ** 3;
    const move = reducedMotion ? 1 : e;
    rig.position.y = -RISE * (1 - move);
    rig.scale.setScalar(START_SCALE + (1 - START_SCALE) * move);
    applyFade(e);
    syncScreen();
  }

  return {
    group,
    count,
    open(index) {
      if (count === 0) return;
      wanted = wrap(index);
      load(wanted);
      if (!open && appear <= 0.001) showNow(wanted, false);
      open = true;
    },
    show(index) {
      if (count === 0) return;
      wanted = wrap(index);
      load(wanted);
      if (!open && appear <= 0.001) showNow(wanted, false);
    },
    close() {
      open = false;
    },
    isOpen: () => open,
    current: () => wanted,
    bounds(target) {
      if (count === 0) return target.makeEmpty();
      const d = device ?? deviceFor(shots[wanted].width / shots[wanted].height);
      target.copy(d.bodyBox).applyMatrix4(placementLeaning);
      return d.baseBox.isEmpty() ? target : target.union(scratchBox.copy(d.baseBox).applyMatrix4(placement));
    },
    facing(target) {
      return target.set(0, 0, 1).applyEuler(orientation);
    },
    update,
    dispose() {
      disposed = true;
      group.removeFromParent();
      for (const d of devices.values()) {
        for (const root of [d.body, d.base]) {
          root.traverse((node) => {
            if (node instanceof Mesh || node instanceof LineSegments) node.geometry.dispose();
          });
        }
        for (const s of d.surfaces) s.dispose();
        for (const l of d.lines) l.material.dispose();
      }
      screen.dispose();
      for (const slot of slots) slot.texture?.dispose();
    },
  };
}
