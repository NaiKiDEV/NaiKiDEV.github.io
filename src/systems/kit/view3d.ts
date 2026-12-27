import { BufferGeometry, PerspectiveCamera, Scene, Vector3, type Object3D, type WebGLRenderTarget } from "three";
import { createPipeline } from "../../scene/pipeline";
import { createQualityGovernor } from "../../scene/quality";
import type { SceneSpec, ScreenInsets } from "../../scene/types";
import { createWorld } from "../../scene/world";
import { createBackdrop } from "./backdrop";
import { boardMarks, createBoards } from "./boards";
import { breathe } from "./breathe";
import { fitLens, type Pose } from "./camera";
import { createCrowds } from "./crowds";
import { clamp01, easeInOut } from "./ease";
import { createFraming, type Framed } from "./framing";
import { FACING, onGround, type Format } from "./ground";
import { wireKey } from "./keys";
import { createLines, MOST_WAITING } from "./lines";
import { createMarks, MAX_PARTS } from "./marks";
import { createParts, type Part } from "./parts";
import { createRings } from "./rings";
import { createShades } from "./shades";
import type { Sim } from "./sim";
import { createTags } from "./tags";
import { createTokens } from "./tokens";
import type { Drawing } from "./types";
import type { Scenery, View } from "./view";
import { createWires } from "./wires";

const GLIDE = 0.8;
const BUILD_WAIT = 0.12;
const WIRE_WAIT = 0.5;
const LIT = 1.5;
const WARMUP = 3;
const STILL = 1000;
const LAMP = { position: [-4, 27, 9], target: [-0.4, 0, 0.4], angle: 0.78, power: 4.3 } as const;

export interface ViewOptions {
  canvas: HTMLCanvasElement;
  drawing: Drawing;
  tags: ReadonlyMap<string, HTMLElement>;
  insets: () => ScreenInsets;
  reducedMotion: boolean;
}

export async function createView3d({ canvas, drawing, tags, insets, reducedMotion }: ViewOptions): Promise<View> {
  const pipeline = createPipeline(canvas);
  await breathe();
  const { renderer } = pipeline;
  renderer.shadowMap.autoUpdate = false;
  const spec: SceneSpec = { slug: "system", overview: { position: [0, 20, 20], target: [0, 0, 0] }, chambers: [], pieces: [], flows: [], chapters: [], lamp: LAMP };
  const world = createWorld(spec);
  world.cursorLight.intensity = 0;
  const camera = new PerspectiveCamera(30, 1, 0.1, 300);
  const overlay = new Scene();
  const backdrop = createBackdrop(renderer);

  const parts = await createParts(world.root, drawing.pieces, reducedMotion);
  await breathe();
  const order = new Map(parts.list.map((p, i) => [p.spec.id, i]));
  if (parts.list.length > MAX_PARTS) throw new Error(`the marks shader has room for ${MAX_PARTS} parts`);
  const indexOf = (id: string): number => {
    const index = order.get(id);
    if (index === undefined) throw new Error(`no part "${id}"`);
    return index;
  };
  const partOf = (id: string): Part => parts.list[indexOf(id)];

  const capacity = drawing.boards.reduce((n, b) => n + boardMarks(b), 0) + drawing.crowds.reduce((n, c) => n + c.most, 0) + drawing.lines.length * MOST_WAITING;
  const marks = createMarks(overlay, capacity);
  const crowds = createCrowds(world.root, marks, drawing.crowds, parts.all, indexOf);
  const boards = createBoards(marks, drawing.boards, indexOf);
  const lines = createLines(marks, drawing.lines, drawing.waitingPerMark, indexOf, (id) => ({ box: partOf(id).box, round: partOf(id).spec.round ?? false }), FACING);
  const wires = createWires(world.root, parts.all, drawing.wires);
  const top = new Vector3();
  const tokens = createTokens(
    overlay,
    wires,
    (id) => {
      const p = parts.all.get(id);
      return p ? top.set(p.x, p.box.max.y, p.z).clone() : null;
    },
    (from, to, seed, paint) => {
      boards.touch(to, from, seed, paint);
      boards.touch(from, to, seed, paint);
      crowds.flash(to, seed, paint);
    },
  );

  await breathe();
  const shades = createShades(overlay, parts.list);
  const rings = createRings(overlay, parts.list);
  const labels = createTags(tags);
  const framing = createFraming(drawing, partOf, labels.size);

  let sim: Sim | null = null;
  let scenery: Scenery | null = null;
  let format: Format = "wide";
  let step = -1;
  const base: Pose = { position: new Vector3(0, 30, 30), target: new Vector3() };
  let glide: { from: Pose; to: Pose; t: number } | null = null;
  let time = 0;
  let width = 0;
  let height = 0;
  let shaped = "";
  let litUntil = 0;
  let stale = true;
  let first = true;

  function arrange({ plan, places }: Pick<Framed, "plan" | "places">, present: ReadonlySet<string>, instant: boolean): void {
    parts.arrange(places, present, instant, BUILD_WAIT);
    wires.route(new Map(Object.entries(plan.via ?? {}).map(([key, spot]) => [key, onGround(spot)])), places, instant);
  }

  function aim(snap: boolean): void {
    if (!scenery || width < 2) return;
    const lens = fitLens(camera, width, height, insets());
    const picked = framing.choose(scenery, lens);
    const jump = snap || reducedMotion || first;
    const moved = picked.format !== format || scenery.step !== step || first;
    format = picked.format;
    step = scenery.step;
    if (moved) {
      arrange(picked, new Set(scenery.layout.pieces), jump);
    }
    const found = framing.labels(scenery, picked, lens);
    labels.aim(found, jump);
    for (const [id, { side }] of found) lines.open(id, side);
    if (jump) {
      glide = null;
      base.position.copy(picked.pose.position);
      base.target.copy(picked.pose.target);
    } else glide = { from: { position: base.position.clone(), target: base.target.clone() }, to: picked.pose, t: 0 };
    stale = true;
  }

  function moveCamera(dt: number): boolean {
    const moving = glide !== null;
    if (glide) {
      glide.t = clamp01(glide.t + dt / GLIDE);
      const e = easeInOut(glide.t);
      base.position.lerpVectors(glide.from.position, glide.to.position, e);
      base.target.lerpVectors(glide.from.target, glide.to.target, e);
      labels.glide(e);
      if (glide.t >= 1) glide = null;
    }
    camera.position.copy(base.position);
    camera.lookAt(base.target);
    return moving;
  }

  function resize(): void {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w < 2 || h < 2) return;
    const { left, right, top: above, bottom } = insets();
    const shape = [w, h, left, right, above, bottom, window.devicePixelRatio].join(" ");
    if (shape === shaped) return;
    shaped = shape;
    width = w;
    height = h;
    const { dpr } = pipeline.resize(width, height);
    labels.measure();
    aim(glide === null);
    tokens.setPixelScale(height * dpr * 0.62, dpr);
    stale = true;
  }

  const quality = createQualityGovernor((scale) => {
    pipeline.setResolutionScale(scale);
    const { dpr } = pipeline.resize(width, height);
    tokens.setPixelScale(height * dpr * 0.62, dpr);
    stale = true;
  });

  function drawWorld(dt: number): void {
    const camerasMove = moveCamera(dt);
    const { moving, share } = parts.update(dt);
    if (share !== null) wires.follow(share);
    if (litUntil > 0 && time > litUntil) {
      litUntil = 0;
      parts.highlight([], false);
    }
    const wiring = wires.update(dt);
    const packing = crowds.update(dt, moving || stale);
    if (stale || camerasMove || moving || wiring || packing) {
      if (stale || moving || packing) renderer.shadowMap.needsUpdate = true;
      stale = false;
      shades.follow();
      parts.list.forEach((p, i) => marks.part(i, p.x, 0, p.z, p.height));
      pipeline.render(world.scene, camera, 0);
      backdrop.keep();
      return;
    }
    backdrop.draw();
  }

  let compiled = false;
  let drawn = 0;

  function passes(): Map<Object3D, WebGLRenderTarget | null> {
    const found = new Map<Object3D, WebGLRenderTarget | null>();
    const draw = renderer.render;
    renderer.render = (scene) => {
      found.set(scene, renderer.getRenderTarget());
    };
    try {
      pipeline.render(world.scene, camera, 0);
    } finally {
      renderer.render = draw;
    }
    return found.set(overlay, null);
  }

  async function compile(): Promise<void> {
    const waits: Promise<unknown>[] = [];
    for (const [scene, target] of passes()) {
      await breathe();
      renderer.setRenderTarget(target);
      waits.push(renderer.compileAsync(scene, camera));
      renderer.setRenderTarget(null);
    }
    await Promise.all(waits);
  }

  void compile().finally(() => (compiled = true));

  return {
    ready: () => compiled,
    show(next) {
      scenery = next;
      const present = new Set(next.layout.pieces);
      const instant = first || reducedMotion;
      const samePlace = next.step === step && !first;
      labels.show(present);
      if (samePlace) {
        arrange(framing.arrangement(format, step), present, instant);
        stale = true;
      } else {
        labels.measure();
        aim(first);
      }
      wires.setPresent(new Set(next.layout.wires.map(([a, b]) => wireKey(a, b))), instant, next.added.length > 0 ? WIRE_WAIT : 0.1);
      crowds.set((key) => next.counts[key] ?? 0, instant);
      if (next.added.length > 0 && !reducedMotion) {
        parts.highlight(next.added, true);
        litUntil = time + LIT;
      }
      first = false;
    },
    attach(next) {
      sim = next;
      if (!reducedMotion) next.watch(tokens.watcher);
    },
    detach() {
      sim = null;
      tokens.release();
      lines.release();
    },
    setHot(ids) {
      rings.set(ids);
    },
    frame(dt, rawDt) {
      time += dt;
      if (time > WARMUP && !reducedMotion) quality.measure(rawDt);
      const pace = reducedMotion ? STILL : dt;
      drawWorld(pace);
      if (sim && scenery) boards.update(sim, scenery.counts, pace);
      lines.update(sim, pace);
      crowds.glow(pace);
      rings.update(pace);
      tokens.update(dt);
      if (drawn++ === 0) return;
      marks.flush();
      renderer.clearDepth();
      renderer.render(overlay, camera);
    },
    resize,
    refit() {
      shaped = "";
      resize();
    },
    dispose() {
      tokens.clear();
      world.scene.traverse((node) => {
        if ("geometry" in node && node.geometry instanceof BufferGeometry) node.geometry.dispose();
      });
      marks.dispose();
      shades.dispose();
      backdrop.dispose();
      pipeline.dispose();
      renderer.forceContextLoss();
    },
  };
}
