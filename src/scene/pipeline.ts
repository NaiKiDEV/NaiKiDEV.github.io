
import {
  DepthTexture,
  FloatType,
  HalfFloatType,
  LinearFilter,
  Mesh,
  NearestFilter,
  OrthographicCamera,
  PCFShadowMap,
  PlaneGeometry,
  RedFormat,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget,
  WebGLRenderer,
  type PerspectiveCamera,
} from "three";
import { blurFragment, distanceFragment, fullscreenVertex, glowExtractFragment, occlusionBlurFragment, occlusionFragment, printFragment, veilFragment, veilVertex } from "./shaders";

const MAX_DPR = 2;
const MIN_RESOLUTION_SCALE = 0.5;
const MAX_RESOLUTION_SCALE = 1;
const GLOW_DIVISOR = 4;
const FROST = { perWidth: 1 / 1120, min: 0.65, max: 1.8, passes: 2, reach: 3 } as const;
const SCREEN = 0.38;
const OCCLUSION_MIN_SCALE = 0.8;
const OCCLUSION = { divisor: 2, reach: 1.1, strength: 5.5 } as const;
const PAPER = new Vector3(0.071, 0.078, 0.086);
const INK = new Vector3(0.925, 0.91, 0.875);
const ACCENT = new Vector3(1.0, 0.698, 0.243);

export interface Veil {
  setClarity(clarity: number): void;
}

export interface PipelineOptions {
  dotScale?: number;
}

export interface Pipeline {
  renderer: WebGLRenderer;
  render(scene: Scene, camera: PerspectiveCamera, time: number): void;
  resize(width: number, height: number): { dpr: number };
  setResolutionScale(scale: number): void;
  addVeil(source: Mesh): Veil;
  dispose(): void;
}

function pass(fragmentShader: string, uniforms: Record<string, { value: unknown }>): { scene: Scene; material: ShaderMaterial } {
  const material = new ShaderMaterial({ vertexShader: fullscreenVertex, fragmentShader, uniforms, depthTest: false, depthWrite: false });
  const scene = new Scene();
  scene.add(new Mesh(new PlaneGeometry(2, 2), material));
  return { scene, material };
}

export function createPipeline(canvas: HTMLCanvasElement, options: PipelineOptions = {}): Pipeline {
  const { dotScale = 1 } = options;
  const renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: "high-performance" });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.autoClear = false;

  const sceneTarget = new WebGLRenderTarget(1, 1, { samples: 4, type: HalfFloatType, depthTexture: new DepthTexture(1, 1) });
  const glowA = new WebGLRenderTarget(1, 1, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter });
  const glowB = glowA.clone();
  const shadesContacts = renderer.extensions.has("EXT_color_buffer_float");
  const distanceTarget = new WebGLRenderTarget(1, 1, { type: FloatType, format: RedFormat, minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: false });
  const occlusionA = new WebGLRenderTarget(1, 1, { format: RedFormat, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
  const occlusionB = occlusionA.clone();
  const veilTarget = new WebGLRenderTarget(1, 1, { minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
  const frostA = glowA.clone();
  const frostB = glowA.clone();
  const veilScene = new Scene();
  const veilAt = new Vector3();
  let veilDistance = 0;
  const veils: { source: Mesh; mesh: Mesh; material: ShaderMaterial }[] = [];
  const quadCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const extract = pass(glowExtractFragment, { uScene: { value: sceneTarget.texture }, uAccent: { value: ACCENT } });
  const blur = pass(blurFragment, { uSource: { value: null }, uStep: { value: new Vector2() } });
  const depth = { value: sceneTarget.depthTexture };
  const range = { value: distanceTarget.texture };
  const measure = pass(distanceFragment, { uDepth: depth, uLens: { value: new Vector2() } });
  const occlude = pass(occlusionFragment, {
    uDistance: range,
    uView: { value: new Vector4() },
    uRes: { value: new Vector2(1, 1) },
    uReach: { value: OCCLUSION.reach },
    uPixels: { value: 1 },
    uStrength: { value: OCCLUSION.strength },
  });
  const soften = pass(occlusionBlurFragment, { uSource: { value: null }, uDistance: range, uStep: { value: new Vector2() } });
  const print = pass(printFragment, {
    uScene: { value: sceneTarget.texture },
    uGlow: { value: glowA.texture },
    uOcclusion: { value: occlusionA.texture },
    uVeil: { value: veilTarget.texture },
    uVeiled: { value: 0 },
    uFrost: { value: frostA.texture },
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

  const shading = (): boolean => shadesContacts && resolutionScale >= OCCLUSION_MIN_SCALE;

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
    if (veils.length > 0) {
      veilTarget.setSize(w, h);
      const grain = Math.min(Math.max(width * FROST.perWidth, FROST.min), FROST.max);
      frostA.setSize(Math.ceil(width / grain), Math.ceil(height / grain));
      frostB.setSize(frostA.width, frostA.height);
    }
    const ow = Math.ceil(w / OCCLUSION.divisor);
    const oh = Math.ceil(h / OCCLUSION.divisor);
    distanceTarget.setSize(ow, oh);
    occlusionA.setSize(ow, oh);
    occlusionB.setSize(ow, oh);
    occlude.material.uniforms.uRes.value.set(ow, oh);
    const u = print.material.uniforms;
    u.uRes.value.set(w, h);
    u.uDpr.value = dpr;
    u.uCell.value = (width < 700 ? 3.5 : 4.2) * dotScale * dpr;
    if (!shading()) clearOcclusion();
    return { dpr };
  }

  function setResolutionScale(scale: number): void {
    const next = Math.min(Math.max(scale, MIN_RESOLUTION_SCALE), MAX_RESOLUTION_SCALE);
    if (!Number.isFinite(next) || next === resolutionScale) return;
    resolutionScale = next;
    if (size) resize(size.width, size.height);
  }

  function clearOcclusion(): void {
    renderer.setRenderTarget(occlusionA);
    renderer.setClearColor(0xffffff, 1);
    renderer.clear();
    renderer.setRenderTarget(null);
  }

  function blurInto(source: WebGLRenderTarget, target: WebGLRenderTarget, dx: number, dy: number): void {
    blur.material.uniforms.uSource.value = source.texture;
    blur.material.uniforms.uStep.value.set(dx / source.width, dy / source.height);
    renderer.setRenderTarget(target);
    renderer.render(blur.scene, quadCamera);
  }

  function softenInto(source: WebGLRenderTarget, target: WebGLRenderTarget, dx: number, dy: number): void {
    soften.material.uniforms.uSource.value = source.texture;
    soften.material.uniforms.uStep.value.set(dx / source.width, dy / source.height);
    renderer.setRenderTarget(target);
    renderer.render(soften.scene, quadCamera);
  }

  function addVeil(source: Mesh): Veil {
    const clarity = { value: 0 };
    const material = new ShaderMaterial({
      vertexShader: veilVertex,
      fragmentShader: veilFragment,
      uniforms: { uDepth: depth, uRes: print.material.uniforms.uRes, uClarity: clarity },
      depthTest: false,
      depthWrite: false,
    });
    const mesh = new Mesh(source.geometry, material);
    mesh.matrixAutoUpdate = false;
    mesh.frustumCulled = false;
    veilScene.add(mesh);
    veils.push({ source, mesh, material });
    print.material.uniforms.uVeiled.value = 1;
    if (size) resize(size.width, size.height);
    return {
      setClarity(value) {
        clarity.value = value;
      },
    };
  }

  function drawVeils(camera: PerspectiveCamera): void {
    if (veils.length === 0) return;
    for (const v of veils) v.mesh.matrix.copy(v.source.matrixWorld);
    renderer.setRenderTarget(veilTarget);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(veilScene, camera);
    const step = sceneTarget.width / frostA.width;
    const distance = Math.min(...veils.map((v) => veilAt.setFromMatrixPosition(v.source.matrixWorld).distanceTo(camera.position)));
    veilDistance = Math.max(veilDistance, distance);
    const spread = 0.8 * Math.min(veilDistance / distance, FROST.reach);
    blurInto(sceneTarget, frostB, step * 0.35, 0);
    blurInto(frostB, frostA, 0, spread);
    for (let i = 1; i < FROST.passes; i++) {
      blurInto(frostA, frostB, spread, 0);
      blurInto(frostB, frostA, 0, spread);
    }
  }

  function render(scene: Scene, camera: PerspectiveCamera, time: number): void {
    renderer.setRenderTarget(sceneTarget);
    renderer.setClearColor(0x000000, 1);
    renderer.clear();
    renderer.render(scene, camera);

    if (shading()) {
      const lens = camera.projectionMatrixInverse.elements;
      measure.material.uniforms.uLens.value.set(lens[11], lens[15]);
      renderer.setRenderTarget(distanceTarget);
      renderer.render(measure.scene, quadCamera);
      occlude.material.uniforms.uView.value.set(lens[0], lens[5], lens[12], lens[13]);
      occlude.material.uniforms.uPixels.value = camera.projectionMatrix.elements[5] * occlusionA.height * 0.5;
      renderer.setRenderTarget(occlusionA);
      renderer.render(occlude.scene, quadCamera);
      softenInto(occlusionA, occlusionB, 1, 0);
      softenInto(occlusionB, occlusionA, 0, 1);
    }

    drawVeils(camera);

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
    distanceTarget.dispose();
    occlusionA.dispose();
    occlusionB.dispose();
    veilTarget.dispose();
    frostA.dispose();
    frostB.dispose();
    for (const v of veils) v.material.dispose();
    measure.material.dispose();
    occlude.material.dispose();
    soften.material.dispose();
    extract.material.dispose();
    blur.material.dispose();
    print.material.dispose();
    renderer.dispose();
  }

  return { renderer, render, resize, setResolutionScale, addVeil, dispose };
}
