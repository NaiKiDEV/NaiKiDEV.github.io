import "./instrument.css";
import { onStageOpen, stageVisible } from "../../lib/stage";
import type { Instrument, InstrumentHost } from "../kit/types.ts";
import { BuildView, type Emphasis } from "./build-view.ts";
import { paintDockerfile, paintIgnore } from "./editor-paint.ts";
import { el } from "./elements.ts";
import { FilesPanel } from "./files-panel.ts";
import { Foot } from "./foot.ts";
import { matching } from "./matching.ts";
import { commit, digestOf, emptyCache, exported, imageName, plan, type Cache, type Plan, type World } from "./model.ts";
import { FILES, type DockerPreset } from "./project.ts";
import { sceneOf, type Scene } from "./scene.ts";
import { Targets } from "./targets.ts";
import { describe, summary } from "./words.ts";

interface Inputs {
  readonly versions: Readonly<Record<string, number>>;
  readonly registry: Readonly<Record<string, number>>;
  readonly texts: Readonly<Record<string, string>>;
}

function createInstrument(): Instrument<DockerPreset> {
  let host: InstrumentHost | null = null;
  let texts: Record<string, string> = { Dockerfile: "", ".dockerignore": "" };
  let versions: Record<string, number> = {};
  let registry: Record<string, number> = {};
  let built: Inputs = { versions: {}, registry: {}, texts: {} };
  let cache: Cache = emptyCache();
  let origin: Scene["origin"] = "builder";
  let dropped: ReadonlySet<string> = new Set();
  let previous = 0;
  let target = "";
  let scene: Scene | null = null;
  let waiting = false;
  let hovered = -1;
  let caret = -1;
  let focusIds: readonly string[] = [];
  let emphasis: Emphasis = { pointed: -1, lit: null, files: new Set() };
  let frame = 0;
  let toneKey = "";
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const narrow = window.matchMedia("(max-width: 1000px)");

  const head = el("div", "dk-head");
  const actions = el("div", "dk-actions");
  const buildBtn = el("button", "tl-btn", "Build");
  buildBtn.type = "button";
  const pruneBtn = el("button", "tl-btn", "Clear cache");
  pruneBtn.type = "button";
  actions.append(buildBtn, pruneBtn);
  const targets = new Targets((name) => {
    target = name;
    changed();
  });
  head.append(targets.root, actions);

  const drawing = el("div", "dk-drawing");
  const canvas = el("canvas", "dk-canvas");
  canvas.setAttribute("role", "img");
  drawing.append(canvas);
  const view = new BuildView(canvas);

  const foot = new Foot();
  const files = new FilesPanel(
    (path) => {
      versions = { ...versions, [path]: (versions[path] ?? 0) + 1 };
      changed();
    },
    (ref) => {
      registry = { ...registry, [ref]: (registry[ref] ?? 0) + 1 };
      changed();
    },
  );

  function compute(): Plan {
    const world: World = { files: FILES, versions, registry, texts };
    return plan(texts.Dockerfile ?? "", texts[".dockerignore"] ?? "", world, cache, { target });
  }

  function sceneFor(p: Plan): Scene {
    const fresh = new Set<string>();
    const moved = new Set<string>();
    if (cache.entries.size > 0) {
      for (const f of FILES) {
        const text = texts[f.path];
        if (text !== undefined ? text !== built.texts[f.path] : (versions[f.path] ?? 0) !== (built.versions[f.path] ?? 0)) fresh.add(f.path);
      }
      for (const name of p.bases) if ((registry[name] ?? 0) !== (built.registry[name] ?? 0)) moved.add(name);
    }
    return sceneOf({
      plan: p,
      dockerfile: texts.Dockerfile ?? "",
      world: { files: FILES, versions, registry, texts },
      cache,
      changed: fresh,
      moved,
      digests: new Map(p.bases.map((name) => [name, digestOf(name, registry[name] ?? 0)])),
      dropped,
      previous,
      origin,
    });
  }

  function loop(now: number): void {
    frame = 0;
    paint(now);
    if (view.busy(now)) frame = requestAnimationFrame(loop);
  }

  function play(): void {
    if (!frame) frame = requestAnimationFrame(loop);
  }

  function paint(now: number): void {
    view.draw(now, emphasis);
    if (scene) foot.detail(scene, emphasis, view.running(now));
    const tones = view.tones(now);
    const key = JSON.stringify(tones);
    if (key !== toneKey) {
      toneKey = key;
      host?.refresh();
    }
  }

  function redraw(): void {
    if (!frame) paint(performance.now());
  }

  function show(next: Scene, isBuilt: boolean, animate: boolean): void {
    scene = next;
    hovered = -1;
    const moving = animate && !reduced.matches;
    waiting = moving && !stageVisible();
    view.show(next, isBuilt, moving && !waiting ? performance.now() : null);
    if (caret >= 0) caret = stepAt(caretLine());
    applyFocus();
    canvas.setAttribute("aria-label", describe(next, isBuilt));
    targets.render(next.plan);
    foot.list(next.plan);
    files.render({ plan: next.plan, dockerfile: texts.Dockerfile ?? "", versions, registry, built });
    applyFileFocus();
    foot.readouts(next, isBuilt, cache.entries.size, narrow.matches);
    cancelAnimationFrame(frame);
    frame = 0;
    loop(performance.now());
    if (view.overflows) drawing.scrollTo({ top: drawing.scrollHeight, left: next.plan.target >= next.columns.length - 1 ? drawing.scrollWidth : 0 });
  }

  function changed(): void {
    host?.edited();
    show(sceneFor(compute()), false, true);
  }

  function build(animate: boolean): Plan {
    const p = compute();
    const next = sceneFor(p);
    if (p.error) {
      show(next, false, animate);
      return p;
    }
    cache = commit(cache, p);
    previous = p.wall;
    origin = "builder";
    dropped = new Set();
    built = { versions: { ...versions }, registry: { ...registry }, texts: { ...texts } };
    show(next, true, animate);
    return p;
  }

  function linesOf(steps: Iterable<number>): number[] {
    const out: number[] = [];
    for (const i of steps) {
      const s = scene?.plan.steps[i];
      if (s) for (let l = s.line; l <= s.endLine; l++) out.push(l);
    }
    return out;
  }

  function applyFocus(): void {
    if (!scene) return;
    if (focusIds.length === 0) {
      emphasis = { pointed: hovered >= 0 ? hovered : caret, lit: null, files: new Set() };
      return;
    }
    emphasis = matching(scene, focusIds);
  }

  function applyFileFocus(): void {
    files.focus(new Set(focusIds.filter((id) => id.startsWith("file:")).map((id) => id.slice(5).toLowerCase())));
  }

  function point(step: number, mark: boolean): void {
    if (step === hovered) return;
    hovered = step;
    applyFocus();
    if (mark) host?.mark("Dockerfile", step >= 0 ? linesOf([step]) : []);
    redraw();
  }

  function stepAt(line: number): number {
    return scene?.plan.steps.findIndex((s) => line >= s.line && line <= s.endLine) ?? -1;
  }

  let input: HTMLTextAreaElement | null = null;
  function caretLine(): number {
    return input ? input.value.slice(0, input.selectionStart).split("\n").length : -1;
  }

  function followCaret(): void {
    const next = document.activeElement === input ? stepAt(caretLine()) : -1;
    if (next === caret) return;
    caret = next;
    applyFocus();
    redraw();
  }

  function bindEditor(): void {
    input = document.querySelector<HTMLTextAreaElement>('[data-file="Dockerfile"] [data-input]');
    if (!input) return;
    const box = input;
    for (const type of ["keyup", "click", "focus", "blur"]) box.addEventListener(type, followCaret);
    box.addEventListener("pointermove", (e) => {
      if (e.pointerType !== "mouse" || e.buttons) return;
      const style = getComputedStyle(box);
      const y = e.offsetY + box.scrollTop - parseFloat(style.paddingTop);
      point(stepAt(Math.floor(y / parseFloat(style.lineHeight)) + 1), false);
    });
    box.addEventListener("pointerleave", () => point(-1, false));
  }

  function bindCanvas(): void {
    const over = (e: PointerEvent): void => {
      const r = canvas.getBoundingClientRect();
      const hit = view.hit(e.clientX - r.left, e.clientY - r.top);
      if (hit.file >= 0 && focusIds.length === 0) {
        point(-1, true);
        emphasis = { ...emphasis, pointed: -1, files: new Set([hit.file]) };
        redraw();
        return;
      }
      if (emphasis.files.size && focusIds.length === 0) {
        applyFocus();
        redraw();
      }
      point(hit.step, true);
    };
    canvas.addEventListener("pointermove", (e) => e.pointerType === "mouse" && over(e));
    canvas.addEventListener("pointerdown", over);
    canvas.addEventListener("pointerleave", (e) => {
      if (e.pointerType !== "mouse") return;
      point(-1, true);
      applyFocus();
      redraw();
    });
  }

  buildBtn.addEventListener("click", () => {
    host?.edited();
    const p = build(true);
    host?.announce(p.error ? `Build fails at ${p.error}` : `Built, ${summary(p)}`);
  });

  pruneBtn.addEventListener("click", () => {
    cache = emptyCache();
    origin = "builder";
    dropped = new Set();
    previous = 0;
    host?.announce("Cache cleared");
    changed();
  });

  return {
    mount(h) {
      host = h;
      h.output.replaceChildren(head, drawing, foot.root, foot.steps);
      h.panel("context")?.replaceChildren(files.root);
      bindEditor();
      bindCanvas();
      const fit = (): void => {
        view.resize(drawing.clientWidth, drawing.clientHeight, narrow.matches);
        redraw();
      };
      new ResizeObserver(fit).observe(drawing);
      fit();
      void document.fonts.ready.then(fit);
      onStageOpen(() => {
        if (!waiting) return;
        waiting = false;
        view.replay(performance.now());
        play();
      });
    },
    apply(preset) {
      texts = { ...preset.files };
      versions = {};
      registry = {};
      cache = emptyCache();
      target = preset.target ?? "";
      origin = "builder";
      dropped = new Set();
      previous = 0;
      if (preset.before !== null) {
        const then = { ...texts, ...preset.before };
        const p = plan(then.Dockerfile ?? "", then[".dockerignore"] ?? "", { files: FILES, versions: {}, registry: {}, texts: then }, cache, { target });
        cache = commit(cache, p);
        previous = p.wall;
        built = { versions: {}, registry: {}, texts: then };
        if (preset.runner) {
          const whole = cache;
          cache = exported(cache, p, preset.runner);
          dropped = new Set([...whole.entries].filter(([key]) => !cache.entries.has(key)).map(([, e]) => e.slot));
          origin = preset.runner;
        }
      }
      for (const path of preset.changed ?? []) versions[path] = 1;
      for (const ref of preset.moved ?? []) registry[imageName(ref)] = 1;
      build(true);
    },
    update(next) {
      texts = { ...texts, ...next };
      show(sceneFor(compute()), false, false);
    },
    gutter(file) {
      return file === "Dockerfile" ? view.tones(performance.now()) : {};
    },
    paint(file, text) {
      return file === "Dockerfile" ? paintDockerfile(text) : paintIgnore(text);
    },
    focus(ids, on) {
      focusIds = on ? [...ids] : [];
      applyFocus();
      applyFileFocus();
      host?.mark("Dockerfile", emphasis.lit ? linesOf(emphasis.lit) : []);
      redraw();
    },
  };
}

export const instrument = createInstrument();
