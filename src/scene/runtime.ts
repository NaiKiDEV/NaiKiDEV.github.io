
import { Box3, LineSegments, Mesh, Plane, Raycaster, Vector2, Vector3, type Material, type Object3D } from "three";
import { createDimensionLines } from "./dimensions";
import { createDirector } from "./director";
import { createFlows } from "./flows";
import { INK, lineMaterial } from "./materials";
import { createOverlay } from "./overlay";
import { createPiece, type PieceHandle } from "./pieces";
import { createPipeline } from "./pipeline";
import { createPreview, type PreviewHandle } from "./preview";
import type { Beat, BeatContext, LabelSource, PageData, SceneSpec } from "./types";
import { createWorld } from "./world";

const CLICK_SLOP = 6; 
const MAX_DT = 1 / 20;
const INSPECT_FILL = 0.6;
const PREVIEW_FILL = 0.86;
const SLOW_FRAME = 0.024;
const QUALITY_WINDOW = 2; 
const QUALITY_STEPS = [1, 0.85, 0.7, 0.6] as const;

interface Focus {
  chapter: number | null;
  preview: number | null;
  inspect: string | null;
  hover: string | null;
  labelHover: string | null;
  shots: boolean;
}

export function runScene(root: HTMLElement, canvas: HTMLCanvasElement, spec: SceneSpec, data: PageData): () => void {
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const pipeline = createPipeline(canvas);
  const world = createWorld(spec);
  const director = createDirector(canvas, spec.overview, reducedMotion);
  const overlay = createOverlay(root);
  const text = new Map(data.nodes.map((n) => [n.id, n]));

  const pieces = new Map<string, PieceHandle>();
  for (const p of spec.pieces) {
    const handle = createPiece(p, { reducedMotion });
    world.root.add(handle.group);
    pieces.set(p.id, handle);
  }
  const flowSystem = createFlows(world.root, spec.flows);
  flowSystem.onArrive((flowId, to) => pieces.get(to)?.arrive(flowId));
  flowSystem.onDepart((flowId, from) => pieces.get(from)?.depart(flowId));
  const pickables = [...pieces.values()].flatMap((p) => p.pickables);

  let preview: PreviewHandle | null = null;
  if (spec.preview && data.shots.length > 0) {
    preview = createPreview(spec.preview, data.shots, pipeline.renderer.capabilities.getMaxAnisotropy(), reducedMotion);
    world.root.add(preview.group);
  }

  const labels: LabelSource[] = [
    ...world.chambers.map((c) => ({ id: `chamber:${c.spec.id}`, text: { id: c.spec.id, label: c.spec.label }, anchor: c.anchor, kind: "chamber" as const })),
    ...[...pieces.values()].map((p) => ({ id: p.id, text: text.get(p.id) ?? { id: p.id, label: p.id }, anchor: p.anchor, kind: "piece" as const })),
    ...[...pieces.values()].flatMap((p) =>
      p.inside.map((part, i) => ({ id: `inside:${p.id}:${i}`, text: { id: part.name, label: part.name }, anchor: part.at, kind: "inside" as const })),
    ),
    ...(spec.marks ?? []).map((m) => ({ id: `mark:${m.id}`, text: { id: m.id, label: m.label }, anchor: new Vector3(...m.at), kind: "mark" as const })),
    ...spec.flows
      .filter((f) => f.label)
      .map((f) => ({
        id: `flow:${f.id}`,
        text: { id: f.id, label: f.label ?? f.id },
        anchor: new Vector3(...f.path[Math.floor(f.path.length / 2)]),
        kind: "flow" as const,
      })),
  ];
  overlay.setLabels(labels);
  const allLabelIds = labels.map((l) => l.id);

  const focus: Focus = { chapter: null, preview: null, inspect: null, hover: null, labelHover: null, shots: false };
  const emphasis = new Map<string, number>();
  const hiddenLabels = new Set<string>();
  const hiddenPieces = new Set(spec.preview?.hides ?? []);

  function touchedBy(chapter: number | null): Set<string> | null {
    if (chapter === null) return null;
    return new Set(data.decisions[spec.chapters[chapter].decision]?.touches ?? []);
  }

  function applyFocus(): void {
    const active = focus.preview ?? focus.chapter;
    const touched = touchedBy(active);
    const chapterFlows = new Set(active === null ? [] : (spec.chapters[active].flows ?? []));
    const hover = focus.labelHover ?? focus.hover;
    emphasis.clear();
    hiddenLabels.clear();

    if (focus.shots) {
      for (const p of pieces.values()) {
        p.setLook({ focus: 0, ghost: 1, hover: 0, xray: 0 });
        if (hiddenPieces.has(p.id)) p.group.visible = false;
      }
      for (const o of ambientObjects) o.visible = false;
      for (const f of flowSystem.flows.values()) f.setLook({ emphasis: 0, ghost: 1 });
      for (const id of allLabelIds) hiddenLabels.add(id);
      return;
    }

    for (const p of pieces.values()) {
      if (shotsHidden && hiddenPieces.has(p.id)) hiddenLabels.add(p.id);
      const isInspected = focus.inspect === p.id;
      const isTouched = touched?.has(p.id) ?? false;
      const ghost = focus.inspect ? (isInspected ? 0 : 0.75) : touched ? (isTouched ? 0 : 1) : 0;
      p.setLook({ focus: isTouched ? 1 : 0, ghost, hover: hover === p.id ? 1 : 0, xray: isInspected ? 1 : 0 });
      if (focus.inspect) emphasis.set(p.id, isInspected ? 1 : 0.2);
      else if (touched) emphasis.set(p.id, isTouched ? 1 : 0.15);
      p.inside.forEach((_, i) => emphasis.set(`inside:${p.id}:${i}`, isInspected ? 1 : 0));
      if (isInspected) hiddenLabels.add(p.id);
    }
    for (const c of world.chambers) if (touched || focus.inspect) emphasis.set(`chamber:${c.spec.id}`, 0.1);

    for (const [id, f] of flowSystem.flows) {
      const ends = [f.spec.from, f.spec.to];
      const inChapter = chapterFlows.has(id);
      const nearInspect = focus.inspect !== null && ends.includes(focus.inspect);
      const nearHover = hover !== null && ends.includes(hover);
      const lit = inChapter || nearInspect || nearHover;
      const inScope = touched ? ends.every((e) => touched.has(e)) || inChapter : focus.inspect ? nearInspect : true;
      f.setLook({ emphasis: lit ? 1 : 0, ghost: inScope ? 0 : 1 });
      if (f.spec.label) emphasis.set(`flow:${id}`, lit ? 1 : 0);
    }
  }

  const overviewDirection = new Vector3(...spec.overview.target).sub(new Vector3(...spec.overview.position)).normalize();
  const scratchBox = new Box3();

  function boundsOf(ids: Iterable<string>, flowIds: readonly string[] = [], target = new Box3()): Box3 {
    target.makeEmpty();
    for (const id of ids) {
      const piece = pieces.get(id);
      if (piece) target.union(piece.bounds(scratchBox));
    }
    for (const id of flowIds) {
      const flow = spec.flows.find((f) => f.id === id);
      for (const point of flow?.path ?? []) target.expandByPoint(new Vector3(...point));
    }
    return target;
  }

  function shotFor(chapter: number): void {
    const c = spec.chapters[chapter];
    if (c.shot) {
      director.glideTo(c.shot);
      return;
    }
    const box = boundsOf(touchedBy(chapter) ?? [], c.flows);
    if (box.isEmpty()) director.glideTo(spec.overview);
    else director.frame(box, c.view ? new Vector3(...c.view) : overviewDirection);
  }

  const chapterAnchor = new Vector3();
  const chapterCentre = new Vector3();
  const pieceCentre = new Vector3();
  let anchorPieces: PieceHandle[] = [];
  const anchorCentres: Vector3[] = [];
  function setAnchorPieces(chapter: number | null): void {
    anchorPieces = [...(touchedBy(chapter) ?? [])].flatMap((id) => pieces.get(id) ?? []);
    while (anchorCentres.length < anchorPieces.length) anchorCentres.push(new Vector3());
  }
  function updateChapterAnchor(): void {
    if (focus.chapter === null || anchorPieces.length === 0) return;
    chapterCentre.set(0, 0, 0);
    anchorPieces.forEach((piece, i) => {
      piece.bounds(scratchBox).getCenter(anchorCentres[i]);
      chapterCentre.add(anchorCentres[i]);
    });
    chapterCentre.divideScalar(anchorPieces.length);
    let best = Infinity;
    anchorPieces.forEach((_, i) => {
      const d = anchorCentres[i].distanceToSquared(chapterCentre);
      if (d < best) {
        best = d;
        chapterAnchor.copy(anchorCentres[i]);
      }
    });
  }

  let currentDpr = Math.min(window.devicePixelRatio || 1, 2);
  let beat: Beat | null = null;
  const beatObjects: Object3D[] = [];
  const dimensionMaterial = lineMaterial({ color: INK, opacity: 0.9 });
  const pieceOrThrow = (id: string): PieceHandle => {
    const piece = pieces.get(id);
    if (!piece) throw new Error(`scene "${spec.slug}" has no piece "${id}"`);
    return piece;
  };
  const ctx: BeatContext = {
    piece: (id) => pieceOrThrow(id).group,
    setFlowRate: (id, factor) => flowSystem.flows.get(id)?.setRate(factor),
    setTiles: (id, tiles, fade) => pieces.get(id)?.setTiles?.(tiles, fade),
    tileFrame: (id, index) => {
      const frame = pieceOrThrow(id).tileFrame?.(index);
      if (!frame) throw new Error(`piece "${id}" has no tile ${index}`);
      return frame;
    },
    dimensions: () => {
      const dims = createDimensionLines(dimensionMaterial);
      ctx.add(dims.lines);
      return { set: dims.set, dispose() {} };
    },
    add: (object) => {
      world.root.add(object);
      beatObjects.push(object);
    },
    pixelRatio: () => currentDpr,
    reducedMotion,
  };

  let ambient: Beat | null = null;
  const ambientObjects: Object3D[] = [];
  if (spec.ambient) {
    try {
      ambient = spec.ambient({
        ...ctx,
        add: (object) => {
          world.root.add(object);
          ambientObjects.push(object);
        },
      });
    } catch (error: unknown) {
      console.error("The scene's ambient layer failed to start.", error);
    }
  }

  function endBeat(): void {
    try {
      beat?.dispose();
    } finally {
      beat = null;
      for (const o of beatObjects.splice(0)) {
        o.removeFromParent();
        o.traverse((node) => {
          if (!(node instanceof Mesh || node instanceof LineSegments)) return;
          node.geometry.dispose();
          const materials: Material[] = Array.isArray(node.material) ? node.material : [node.material];
          for (const m of materials) m.dispose();
        });
      }
      for (const f of flowSystem.flows.values()) f.setRate(1);
    }
  }

  function guarded(run: () => void): void {
    try {
      run();
    } catch (error: unknown) {
      console.error("A scene beat failed and was stopped.", error);
      endBeat();
    }
  }

  let shotsHidden = false;
  function restoreAfterShots(): void {
    if (!shotsHidden) return;
    shotsHidden = false;
    for (const id of hiddenPieces) {
      const piece = pieces.get(id);
      if (piece) piece.group.visible = true;
    }
    for (const o of ambientObjects) o.visible = true;
    applyFocus();
  }

  function closeShots(): void {
    if (!focus.shots) return;
    focus.shots = false;
    preview?.close();
    overlay.setPreview(null);
  }

  function openChapter(index: number | null): void {
    endBeat();
    closeShots();
    focus.chapter = index;
    focus.preview = null;
    focus.inspect = null;
    overlay.setInspector(null);
    setAnchorPieces(index);
    updateChapterAnchor();
    overlay.setChapter(index, index === null ? null : chapterAnchor);
    if (index === null) {
      director.glideTo(spec.overview);
    } else {
      const c = spec.chapters[index];
      shotFor(index);
      for (const id of c.flows ?? []) flowSystem.flows.get(id)?.setRate(2.5);
      const make = c.beat ? spec.beats?.[c.beat] : undefined;
      if (make) {
        try {
          beat = make(ctx);
        } catch (error: unknown) {
          console.error("A scene beat failed to start.", error);
          endBeat();
          spec.resetBeats?.();
        }
      }
    }
    applyFocus();
  }

  function restingShot(): void {
    if (focus.chapter === null) director.glideTo(spec.overview);
    else shotFor(focus.chapter);
  }

  function inspect(id: string | null): void {
    closeShots();
    focus.inspect = id;
    const piece = id ? pieces.get(id) : undefined;
    const specPiece = spec.pieces.find((p) => p.id === id);
    const box = piece ? piece.bounds(new Box3()) : null;
    if (piece && specPiece && box && !box.isEmpty()) {
      const t = text.get(piece.id);
      overlay.setInspector({
        id: piece.id,
        label: t?.label ?? piece.id,
        sub: t?.sub,
        note: t?.role,
        inside: specPiece.inside ?? piece.inside.map((i) => i.name),
        anchor: piece.anchor,
      });
      director.frame(box, director.viewDirection(new Vector3()), INSPECT_FILL);
    } else {
      focus.inspect = null;
      overlay.setInspector(null);
      restingShot();
    }
    applyFocus();
  }

  function showShot(index: number): void {
    if (!preview) return;
    const i = ((index % preview.count) + preview.count) % preview.count;
    if (preview.isOpen()) preview.show(i);
    else preview.open(i);
    overlay.setPreview({ index: i, count: preview.count, alt: data.shots[i]?.alt ?? "" });
  }

  function openShots(): void {
    if (!preview) return;
    endBeat();
    focus.chapter = null;
    focus.preview = null;
    focus.inspect = null;
    focus.shots = true;
    shotsHidden = true;
    overlay.setChapter(null, null);
    overlay.setInspector(null);
    showShot(0);
    const look = preview.facing(new Vector3()).negate();
    look.y = Math.min(look.y, -0.2);
    director.frame(preview.bounds(new Box3()), look.normalize(), PREVIEW_FILL);
    applyFocus();
  }

  overlay.onChapter(openChapter);
  overlay.onChapterPreview((i) => {
    if (focus.shots) return;
    focus.preview = i === focus.chapter ? null : i;
    applyFocus();
  });
  overlay.onInspect((id) => inspect(id === null || focus.inspect === id ? null : id));
  overlay.onHover((id) => {
    focus.labelHover = id;
    applyFocus();
  });
  overlay.onPreview((action) => {
    if (!preview) return;
    if (action === "open") openShots();
    else if (action === "close") {
      closeShots();
      applyFocus();
      restingShot();
    } else if (focus.shots) showShot(preview.current() + (action === "next" ? 1 : -1));
  });

  const raycaster = new Raycaster();
  const ndc = new Vector2();
  const boardPlane = new Plane(new Vector3(0, 1, 0), 0);
  const cursor = new Vector3();
  const cursorTarget = new Vector3();
  let pointerIn = false;
  let down: { x: number; y: number } | null = null;
  let pendingPick = false;
  const lastPointer = { x: 0, y: 0 };

  function isShown(object: Object3D): boolean {
    for (let o: Object3D | null = object; o; o = o.parent) if (!o.visible) return false;
    return true;
  }

  function pickAt(x: number, y: number): string | null {
    const rect = canvas.getBoundingClientRect();
    ndc.set(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, director.camera);
    if (raycaster.ray.intersectPlane(boardPlane, cursorTarget)) cursorTarget.y = 1.6;
    if (focus.shots) return null;
    const hits = raycaster.intersectObjects(pickables, false).filter((h) => isShown(h.object));
    const hit = hits[0]?.object.userData.glass ? (hits.find((h) => !h.object.userData.glass) ?? hits[0]) : hits[0];
    return (hit?.object.userData.piece as string | undefined) ?? null;
  }

  const listeners = new AbortController();
  const { signal } = listeners;
  canvas.addEventListener(
    "pointermove",
    (e) => {
      lastPointer.x = e.clientX;
      lastPointer.y = e.clientY;
      pointerIn = e.pointerType === "mouse";
      pendingPick = true;
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > CLICK_SLOP) down = null;
    },
    { signal },
  );
  canvas.addEventListener(
    "pointerleave",
    () => {
      pointerIn = false;
      if (focus.hover) {
        focus.hover = null;
        applyFocus();
      }
    },
    { signal },
  );
  canvas.addEventListener(
    "pointerdown",
    (e) => {
      down = e.button === 0 && e.isPrimary ? { x: e.clientX, y: e.clientY } : null;
    },
    { signal },
  );
  canvas.addEventListener(
    "pointerup",
    (e) => {
      if (!down || !e.isPrimary || e.button !== 0) return;
      down = null;
      if (focus.shots) return;
      const id = pickAt(e.clientX, e.clientY);
      if (id && id !== focus.inspect) inspect(id);
      else if (!id && focus.inspect) inspect(null);
    },
    { signal },
  );
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.key !== "Escape") return;
      if (focus.shots) {
        closeShots();
        applyFocus();
        restingShot();
      } else if (focus.inspect) inspect(null);
      else if (focus.chapter !== null) openChapter(null);
    },
    { signal },
  );

  let width = 1;
  let height = 1;
  function resize(): void {
    width = canvas.clientWidth || window.innerWidth;
    height = canvas.clientHeight || window.innerHeight;
    const { dpr } = pipeline.resize(width, height);
    currentDpr = dpr;
    director.resize(width, height, overlay.insets());
    flowSystem.setPixelScale(height * dpr * 0.62, dpr);
  }
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(canvas);
  resize();
  void document.fonts?.ready.then(() => {
    if (!signal.aborted) resize();
  });

  let quality = 0;
  let qualityTime = 0;
  let qualityFrames = 0;
  function measure(rawDt: number): void {
    if (quality >= QUALITY_STEPS.length - 1 || document.hidden) return;
    if (rawDt > 0.25) {
      qualityTime = 0;
      qualityFrames = 0;
      return;
    }
    qualityTime += rawDt;
    qualityFrames++;
    if (qualityTime < QUALITY_WINDOW) return;
    const average = qualityTime / qualityFrames;
    qualityTime = 0;
    qualityFrames = 0;
    if (average > SLOW_FRAME) {
      quality++;
      pipeline.setResolutionScale(QUALITY_STEPS[quality]);
      resize();
    }
  }

  let last = performance.now();
  let frame = 0;
  let time = 0;
  const motion = reducedMotion ? 0.35 : 1;

  function tick(now: number): void {
    frame = requestAnimationFrame(tick);
    const rawDt = (now - last) / 1000;
    const dt = Math.min(rawDt, MAX_DT);
    last = now;
    time += dt;
    if (time > 3) measure(rawDt);

    if (pendingPick) {
      pendingPick = false;
      const id = pointerIn ? pickAt(lastPointer.x, lastPointer.y) : null;
      canvas.style.cursor = id ? "pointer" : "";
      if (id !== focus.hover) {
        focus.hover = id;
        applyFocus();
      }
    }
    cursor.lerp(cursorTarget, 1 - Math.exp(-dt * 8));
    world.cursorLight.position.copy(cursor);
    world.cursorLight.intensity += ((pointerIn && !focus.shots ? 7 : 0) - world.cursorLight.intensity) * (1 - Math.exp(-dt * 4));

    director.setIdle(focus.chapter === null && focus.inspect === null && !focus.shots && !reducedMotion);
    director.update(dt);
    if (ambient) {
      try {
        ambient.update(dt * motion, time);
      } catch (error: unknown) {
        console.error("The scene's ambient layer failed and was stopped.", error);
        ambient = null;
      }
    }
    if (beat) guarded(() => beat?.update(dt * motion, time));
    for (const p of pieces.values()) p.update(dt, motion);
    flowSystem.update(dt, motion);
    preview?.update(dt);
    if (!focus.shots && preview && !preview.isOpen() && !preview.group.visible) restoreAfterShots();
    updateChapterAnchor();
    pipeline.render(world.scene, director.camera, reducedMotion ? 0 : time);
    overlay.place(director.camera, width, height, emphasis, hiddenLabels);
  }

  applyFocus();
  root.classList.add("is-live");
  frame = requestAnimationFrame(tick);

  function stop(): void {
    cancelAnimationFrame(frame);
    endBeat();
    preview?.dispose();
    resizeObserver.disconnect();
    listeners.abort();
    director.controls.dispose();
    pipeline.dispose();
    overlay.dispose();
  }
  canvas.addEventListener(
    "webglcontextlost",
    (e) => {
      e.preventDefault();
      stop();
      root.dispatchEvent(new CustomEvent("scene:lost"));
    },
    { signal },
  );
  return stop;
}
