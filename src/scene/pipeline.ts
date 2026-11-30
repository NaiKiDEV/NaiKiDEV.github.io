
import {
  HalfFloatType,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  PCFShadowMap,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  WebGLRenderer,
  type Camera,
} from "three";
import { blurFragment, fullscreenVertex, glowExtractFragment, printFragment } from "./shaders";

const MAX_DPR = 2;
const MIN_RESOLUTION_SCALE = 0.5;
const MAX_RESOLUTION_SCALE = 1;
const GLOW_DIVISOR = 4;
const SCREEN = 0.38;
const PAPER = new Vector3(0.071, 0.078, 0.086);
const INK = new Vector3(0.925, 0.91, 0.875);
const ACCENT = new Vector3(1.0, 0.698, 0.243);

export interface Pipeline {
  renderer: WebGLRenderer;
  render(scene: Scene, camera: Camera, time: number): void;
  resize(width: number, height: number): { dpr: number };
  setResolutionScale(scale: number): void;
  dispose(): void;
}

function pass(fragmentShader: string, uniforms: Record<string, { value: unknown }>): { scene: Scene; material: ShaderMaterial } {
  const material = new ShaderMaterial({ vertexShader: fullscreenVertex, fragmentShader, uniforms, depthTest: false, depthWrite: false });
  const scene = new Scene();
  scene.add(new Mesh(new PlaneGeometry(2, 2), material));
  return { scene, material };
}

export function createPipeline(canvas: HTMLCanvasElement): Pipeline {
  const renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: "high-performance" });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.autoClear = false;

  const sceneTarget = new WebGLRenderTarget(1, 1, { samples: 4, type: HalfFloatType });
  const glowA = new WebGLRenderTarget(1, 1, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter });
  const glowB = glowA.clone();
  const quadCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const extract = pass(glowExtractFragment, { uScene: { value: sceneTarget.texture }, uAccent: { value: ACCENT } });
  const blur = pass(blurFragment, { uSource: { value: null }, uStep: { value: new Vector2() } });
  const print = pass(printFragment, {
    uScene: { value: sceneTarget.texture },
    uGlow: { value: glowA.texture },
    uRes: { value: new Vector2(1, 1) },
    uDpr: { value: 1 },
    uTime: { value: 0 },
    uCell: { value: 6 },
    uPaper: { value: PAPER },
    uInk: { value: INK },
    uAccent: { value: ACCENT },
    uGlowStrength: { value: 2.2 },
    uScreen: { value: SCREEN },
  });

  let dpr = 1;
  let resolutionScale = MAX_RESOLUTION_SCALE;
  let size: { width: number; height: number } | null = null;

  function resize(width: number, height: number): { dpr: number } {
    size = { width, height };
    dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR) * resolutionScale;
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    const w = Math.round(width * dpr);
    const h = Math.round(height * dpr);
    sceneTarget.setSize(w, h);
    glowA.setSize(Math.ceil(w / GLOW_DIVISOR), Math.ceil(h / GLOW_DIVISOR));
    glowB.setSize(Math.ceil(w / GLOW_DIVISOR), Math.ceil(h / GLOW_DIVISOR));
    const u = print.material.uniforms;
    u.uRes.value.set(w, h);
    u.uDpr.value = dpr;
    u.uCell.value = (width < 700 ? 3.5 : 4.2) * dpr;
    return { dpr };
  }

  function setResolutionScale(scale: number): void {
    const next = Math.min(Math.max(scale, MIN_RESOLUTION_SCALE), MAX_RESOLUTION_SCALE);
    if (!Number.isFinite(next) || next === resolutionScale) return;
    resolutionScale = next;
    if (size) resize(size.width, size.height);
  }

  function blurInto(source: WebGLRenderTarget, target: WebGLRenderTarget, dx: number, dy: number): void {
    blur.material.uniforms.uSource.value = source.texture;
    blur.material.uniforms.uStep.value.set(dx / source.width, dy / source.height);
    renderer.setRenderTarget(target);
    renderer.render(blur.scene, quadCamera);
  }

  function render(scene: Scene, camera: Camera, time: number): void {
    renderer.setRenderTarget(sceneTarget);
    renderer.setClearColor(0x000000, 1);
    renderer.clear();
    renderer.render(scene, camera);

    renderer.setRenderTarget(glowA);
    renderer.render(extract.scene, quadCamera);
    blurInto(glowA, glowB, 1, 0);
    blurInto(glowB, glowA, 0, 1);
    blurInto(glowA, glowB, 2.2, 0);
    blurInto(glowB, glowA, 0, 2.2);

    print.material.uniforms.uTime.value = time;
    renderer.setRenderTarget(null);
    renderer.render(print.scene, quadCamera);
  }

  function dispose(): void {
    sceneTarget.dispose();
    glowA.dispose();
    glowB.dispose();
    extract.material.dispose();
    blur.material.dispose();
    print.material.dispose();
    renderer.dispose();
  }

  return { renderer, render, resize, setResolutionScale, dispose };
}
