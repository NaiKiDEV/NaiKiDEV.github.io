import {
  Mesh,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  WebGLRenderer,
} from "three";
import { createGallery, FOCUS_DISTANCE, STOP_SPACING, type PrintHit, type ProjectSource, type ViewMetrics } from "./gallery";
import { fullscreenVertex, printPassFragment } from "./shaders";

export interface FrameState {
  time: number;
  stop: number;
  pointer: { x: number; y: number; nx: number; ny: number; energy: number };
  lens: number;
  animate: boolean;
}

export interface HalftoneEngine {
  render(frame: FrameState): void;
  pick(clientX: number, clientY: number): PrintHit | null;
  focusPrint(project: number, print: number): void;
  resize(): void;
  dispose(): void;
}

const PALETTE = { paper: 0x0e1012, ink: 0xe9e6dc, accent: 0xffb23e } as const;
const CAMERA_FOV = 38;
const MAX_DPR = 1.75;
const PARALLAX = { x: 0.35, y: 0.22 } as const;

function hexToVec3(hex: number): Vector3 {
  return new Vector3(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255);
}

function cellSizeFor(width: number): number {
  return width < 640 ? 5.5 : 7;
}

export function createHalftoneEngine(canvas: HTMLCanvasElement, projects: readonly ProjectSource[]): HalftoneEngine {
  const renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: "high-performance" });

  const scene = new Scene();
  const camera = new PerspectiveCamera(CAMERA_FOV, 1, 0.1, 200);

  const gallery = createGallery(scene, projects, renderer.capabilities.getMaxAnisotropy());
  const sceneTarget = new WebGLRenderTarget(1, 1, { samples: 4 });

  const printMaterial = new ShaderMaterial({
    vertexShader: fullscreenVertex,
    fragmentShader: printPassFragment,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uScene: { value: sceneTarget.texture },
      uRes: { value: new Vector2(1, 1) },
      uDpr: { value: 1 },
      uTime: { value: 0 },
      uCell: { value: 7 },
      uPointer: { value: new Vector2(-9999, -9999) },
      uEnergy: { value: 0 },
      uLens: { value: 0 },
      uPaper: { value: hexToVec3(PALETTE.paper) },
      uInk: { value: hexToVec3(PALETTE.ink) },
      uAccent: { value: hexToVec3(PALETTE.accent) },
    },
  });
  const printScene = new Scene();
  printScene.add(new Mesh(new PlaneGeometry(2, 2), printMaterial));
  const printCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

  let cssW = 1;
  let cssH = 1;
  let dpr = 1;
  let view: ViewMetrics = { viewW: 1, viewH: 1, wide: true };

  function resize(): void {
    cssW = window.innerWidth;
    cssH = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);

    renderer.setPixelRatio(dpr);
    renderer.setSize(cssW, cssH, false);
    sceneTarget.setSize(Math.round(cssW * dpr), Math.round(cssH * dpr));

    camera.aspect = cssW / cssH;
    camera.updateProjectionMatrix();

    const viewH = 2 * FOCUS_DISTANCE * Math.tan((CAMERA_FOV * Math.PI) / 360);
    view = { viewW: viewH * camera.aspect, viewH, wide: cssW >= 760 && cssW / cssH > 1.05 };

    const u = printMaterial.uniforms;
    u.uRes.value.set(cssW * dpr, cssH * dpr);
    u.uDpr.value = dpr;
    u.uCell.value = cellSizeFor(cssW) * dpr;
  }


  function updateCamera(frame: FrameState): void {
    const px = frame.animate ? frame.pointer.nx : 0;
    const py = frame.animate ? frame.pointer.ny : 0;
    const z = -frame.stop * STOP_SPACING;
    camera.position.set(px * PARALLAX.x, -py * PARALLAX.y, z);
    camera.lookAt(px * PARALLAX.x * 0.4, -py * PARALLAX.y * 0.4, z - 10);
  }

  function render(frame: FrameState): void {
    updateCamera(frame);
    gallery.update({ stop: frame.stop, time: frame.time, animate: frame.animate }, view);

    const u = printMaterial.uniforms;
    u.uTime.value = frame.time;
    u.uPointer.value.set(frame.pointer.x * dpr, (cssH - frame.pointer.y) * dpr);
    u.uEnergy.value = frame.pointer.energy;
    u.uLens.value = frame.lens;

    renderer.setRenderTarget(sceneTarget);
    renderer.setClearColor(0x000000, 1);
    renderer.clear();
    renderer.render(scene, camera);

    renderer.setRenderTarget(null);
    renderer.render(printScene, printCamera);
  }

  const ndc = new Vector2();
  function pick(clientX: number, clientY: number): PrintHit | null {
    ndc.set((clientX / cssW) * 2 - 1, 1 - (clientY / cssH) * 2);
    return gallery.pick(ndc, camera);
  }

  function dispose(): void {
    gallery.dispose();
    printMaterial.dispose();
    sceneTarget.dispose();
    renderer.dispose();
  }

  resize();
  return { render, pick, focusPrint: gallery.focusPrint, resize, dispose };
}
