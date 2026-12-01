import { AmbientLight, DirectionalLight, LineSegments, Mesh, PerspectiveCamera, Points, Scene, Vector3, type Material } from "three";
import { createPipeline } from "../../../scene/pipeline";
import { createQualityGovernor } from "../../../scene/quality";
import { createOrbit } from "./orbit";
import { createPointer } from "./pointer";
import type { BenchContext, BenchScene, BenchSize, BenchSpec } from "./types";

const MAX_DPR = 1.5;
const MAX_DT = 1 / 20;
const STEADY_GAP = 0.1;
const WARMUP = 1.5;

export interface BenchRuntime<P> {
  sync(props: P): void;
  setActive(active: boolean): void;
  dispose(): void;
}

function addLights(camera: PerspectiveCamera, scene: Scene): void {
  scene.add(camera);
  scene.add(new AmbientLight(0xffffff, 0.2));
  const key = new DirectionalLight(0xffffff, 2.6);
  key.position.set(-3, 3.5, 2.5);
  const fill = new DirectionalLight(0xffffff, 0.35);
  fill.position.set(4, -1, 1);
  camera.add(key, key.target, fill, fill.target);
  key.target.position.set(0, 0, -1);
  fill.target.position.set(0, 0, -1);
}

function disposeScene(scene: Scene): void {
  scene.traverse((node) => {
    if (!(node instanceof Mesh || node instanceof LineSegments || node instanceof Points)) return;
    node.geometry.dispose();
    const materials: Material[] = Array.isArray(node.material) ? node.material : [node.material];
    for (const m of materials) m.dispose();
  });
}

export function startBench<P>(canvas: HTMLCanvasElement, spec: BenchSpec<P>, onLost: () => void): BenchRuntime<P> {
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const pipeline = createPipeline(canvas);
  const scene = new Scene();
  const camera = new PerspectiveCamera(30, 1, 0.1, 100);
  addLights(camera, scene);
  const orbit = createOrbit(spec.view, reducedMotion);
  const size = { width: 1, height: 1, dpr: 1 };
  let baseScale = 1;
  let qualityScale = 1;
  let active = false;
  let disposed = false;
  let frame = 0;
  let last = 0;
  let time = 0;
  let steady = 0;

  const wake = (): void => {
    if (active && !disposed && frame === 0) frame = requestAnimationFrame(tick);
  };
  const pointer = createPointer(canvas, camera, orbit, wake, spec.keys === undefined);
  const projected = new Vector3();

  const ctx: BenchContext = {
    scene,
    camera,
    canvas,
    size,
    reducedMotion,
    orbit,
    pointer,
    invalidate: wake,
    project(point) {
      projected.copy(point).project(camera);
      return {
        x: ((projected.x + 1) / 2) * size.width,
        y: ((1 - projected.y) / 2) * size.height,
        inFront: projected.z < 1,
      };
    },
  };

  let content: BenchScene<P>;
  try {
    content = spec.build(ctx);
  } catch (error: unknown) {
    pointer.dispose();
    disposeScene(scene);
    pipeline.dispose();
    throw error;
  }

  function applyScale(): void {
    pipeline.setResolutionScale(baseScale * qualityScale);
  }

  function resize(): void {
    const width = canvas.clientWidth || 1;
    const height = canvas.clientHeight || 1;
    baseScale = Math.min(1, MAX_DPR / (window.devicePixelRatio || 1));
    applyScale();
    const { dpr } = pipeline.resize(width, height);
    Object.assign(size, { width, height, dpr });
    camera.aspect = width / height;
    orbit.place(camera);
    content.resize?.(size as BenchSize);
    wake();
  }

  const quality = createQualityGovernor((scale) => {
    qualityScale = scale;
    applyScale();
    resize();
  });

  function tick(now: number): void {
    frame = 0;
    if (!active || disposed) return;
    const rawDt = last === 0 ? 1 / 60 : (now - last) / 1000;
    const continuous = rawDt < STEADY_GAP;
    const dt = continuous ? Math.min(rawDt, MAX_DT) : 1 / 60;
    last = now;
    time += dt;
    steady = continuous ? steady + dt : 0;
    if (steady > WARMUP) quality.measure(rawDt);
    let more = false;
    try {
      more = orbit.update(dt);
      more = content.frame?.(dt, time) === true || more;
      orbit.place(camera);
      pipeline.render(scene, camera, reducedMotion ? 0 : time);
    } catch (error: unknown) {
      console.error("A 3D figure stopped after a frame failed.", error);
      dispose();
      onLost();
      return;
    }
    if (more || pointer.dragging) frame = requestAnimationFrame(tick);
    else last = 0;
  }

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(canvas);
  resize();

  const lost = (e: Event): void => {
    e.preventDefault();
    dispose();
    onLost();
  };
  canvas.addEventListener("webglcontextlost", lost);

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(frame);
    frame = 0;
    resizeObserver.disconnect();
    canvas.removeEventListener("webglcontextlost", lost);
    pointer.dispose();
    try {
      content.dispose?.();
    } finally {
      disposeScene(scene);
      pipeline.dispose();
    }
  }

  return {
    sync(props) {
      if (disposed) return;
      content.sync?.(props);
      wake();
    },
    setActive(next) {
      if (next === active) return;
      active = next;
      if (active) {
        last = 0;
        wake();
      } else if (frame !== 0) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
    },
    dispose,
  };
}
