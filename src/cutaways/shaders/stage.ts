import "./stage.css";
import { onStageOpen, stageVisible } from "../../lib/stage";
import type { Visual, VisualHost } from "../kit/types";
import { BUFFER, requestGpu, type Gpu } from "./gpu.ts";
import { CLOCK, Motion, prefersReduced } from "./motion.ts";
import type { PageContext, ShaderPage } from "./page.ts";
import { resolveScene, type ResolvedScene, type SceneSettings, type ShaderPreset } from "./preset.ts";
import { Probe } from "./probe.ts";
import { assemble, buildProgram, type Program } from "./program.ts";
import { Scene, UNIFORM_SIZE, frameValues, packFrame, type Groups } from "./scene.ts";
import { Shell } from "./shell.ts";

const FRAME_MS = 1000 / 30;
const EDIT_PAUSE_MS = 450;
const KEPT_PROGRAMS = 32;

const NO_GPU = "This visual needs WebGPU, which this browser doesn't provide.";
const NO_EDITS = "Edited code needs WebGPU to run, which this browser doesn't provide.";
const LOST_GPU = "The GPU device stopped responding. Reload the page to start it again.";

const within = (v: number): number => Math.min(0.9999, Math.max(0, v));

export function createShaderStage(page: ShaderPage): Visual<ShaderPreset> {
  const reduced = prefersReduced();
  const motion = new Motion(reduced);
  let host: VisualHost | null = null;
  let gpu: Gpu | null = null;
  let scene: Scene | null = null;
  let program: Program | null = null;
  let uniform: GPUBuffer | null = null;
  let groups: Groups | null = null;
  let failed = "";
  let sceneSettings: SceneSettings = {};
  let settings: ResolvedScene = resolveScene();
  let pending: ShaderPreset | null = null;
  let locked = false;
  let playing = false;
  let time = 0;
  let pick: [number, number] = [0.5, 0.5];
  let target: readonly [number, number] = [1, 1];
  let onScreen = false;
  let raf = 0;
  let timer = 0;
  let editTimer = 0;
  let lastNow = 0;
  let stale = true;
  let fresh = true;
  let inspecting = false;
  let inspectDue = true;
  let buildSeq = 0;
  let resetCells = true;
  const kept = new Map<string, Program>();

  const shell = new Shell(page.panes);
  const { root, play, tools, pickOut, timeOut, main, note, code, panes } = shell;
  shell.onOpen = (id) => {
    page.open?.(id);
    redraw();
  };

  const ctx: PageContext = {
    get gpu() {
      return gpu;
    },
    get scene() {
      return scene;
    },
    get program() {
      return program;
    },
    get time() {
      return time;
    },
    get playing() {
      return playing;
    },
    motion,
    settings: () => settings,
    setScene(patch) {
      sceneSettings = { ...sceneSettings, ...patch };
      settings = resolveScene(sceneSettings);
      code.reset.disabled = false;
      void rebuild();
    },
    pick: () => pixel(),
    setPick(at, read = true) {
      if (failed && !page.offline) return;
      pick = [within(at[0]), within(at[1])];
      if (read) inspectDue = true;
      redraw(read);
      paintBar();
    },
    redraw,
    inspect() {
      inspectDue = true;
      request();
    },
    announce: (text) => host?.announce(text),
  };

  function pixel(): readonly [number, number] | null {
    if (!gpu && !page.offline) return null;
    return [Math.min(target[0] - 1, Math.floor(pick[0] * target[0])), Math.min(target[1] - 1, Math.floor(pick[1] * target[1]))];
  }

  function paintBar(): void {
    const p = pixel();
    pickOut.textContent = page.picked?.() ?? (p ? `Pixel ${p[0]}, ${p[1]}` : "");
    timeOut.textContent = page.timed?.() === false ? "" : `${time.toFixed(2)} s`;
  }

  function setPlaying(on: boolean): void {
    playing = on;
    if (on) motion.set(CLOCK, -1);
    play.textContent = on ? "Pause" : "Play";
    lastNow = 0;
    if (!on) inspectDue = true;
    request();
  }

  function load(preset: ShaderPreset): void {
    locked = false;
    code.reset.disabled = true;
    code.setFiles(preset.files);
    sceneSettings = preset.scene ?? {};
    settings = resolveScene(sceneSettings);
    motion.set(CLOCK, -1);
    if (preset.time !== undefined) time = preset.time;
    if (preset.pick) pick = [preset.pick[0], preset.pick[1]];
    shell.show(failed && !page.offline ? "code" : shell.first);
    code.markBlock(preset.mark);
    resetCells = true;
    playing = false;
    play.textContent = "Play";
    void rebuild(() => {
      page.apply(preset);
      aim();
      play.disabled = Boolean(failed) || page.timed?.() === false;
      setPlaying(Boolean(preset.play) && !reduced && !failed);
      paintBar();
    });
  }

  async function rebuild(then?: () => void): Promise<void> {
    if (!gpu || !scene) {
      if (page.offline && failed) {
        code.showErrors([{ file: null, line: 0, column: 0, text: failed === NO_GPU ? NO_EDITS : failed }]);
        then?.();
      }
      paintBar();
      redraw(true);
      return;
    }
    const seq = ++buildSeq;
    const source = assemble(code.files());
    const key = `${JSON.stringify(settings)}\n${source.code}`;
    let next = kept.get(key) ?? null;
    if (!next) {
      const result = await buildProgram(gpu, scene, source, settings);
      if (seq !== buildSeq || failed) return;
      if (!result.program) {
        code.showErrors(result.errors);
        const first = result.errors[0];
        if (first) host?.announce(first.line > 0 ? `Error on line ${first.line}: ${first.text}` : first.text);
        return;
      }
      next = result.program;
      kept.set(key, next);
      if (kept.size > KEPT_PROGRAMS) kept.delete(kept.keys().next().value!);
    }
    code.showErrors([]);
    if (scene.prepare(settings, resetCells)) groups = null;
    resetCells = false;
    program = next;
    await page.built?.(next);
    if (seq !== buildSeq || failed) return;
    then?.();
    inspectDue = true;
    redraw(true);
  }

  function running(): boolean {
    if (!onScreen || document.hidden || !stageVisible() || !main.width) return false;
    return failed ? Boolean(page.offline) : Boolean(gpu && program);
  }

  function redraw(all = false): void {
    stale = true;
    if (all) fresh = true;
    request();
  }

  function request(): void {
    if (raf || !running()) return;
    window.clearTimeout(timer);
    timer = 0;
    raf = requestAnimationFrame(tick);
  }

  function tick(now: number): void {
    raf = 0;
    if (!running()) return;
    const dt = lastNow && playing ? Math.min(0.1, (now - lastNow) / 1000) : 0;
    lastNow = playing ? now : 0;
    if (dt) time += dt;
    const moving = motion.step(now);
    const clock = motion.get(CLOCK, -1);
    const swept = clock >= 0 && clock !== time;
    if (swept) time = clock;
    if (clock >= 0 && !motion.moving(CLOCK)) {
      motion.set(CLOCK, -1);
      inspectDue = true;
    }
    if (stale || moving || playing || swept) draw(dt > 0 || swept);
    if (inspectDue && !inspecting) void inspect();
    if (motion.busy || stale) request();
    else if (playing && !timer) {
      timer = window.setTimeout(() => {
        timer = 0;
        request();
      }, FRAME_MS - 4);
    }
  }

  function draw(advance: boolean): void {
    const all = fresh || advance;
    stale = false;
    fresh = false;
    if (gpu && scene && program && uniform && page.frame) {
      if (!groups) groups = scene.groups(uniform);
      const values = frameValues(program.scene, time, target[0], target[1]);
      if (all) gpu.device.queue.writeBuffer(uniform, 0, packFrame(values) as Float32Array<ArrayBuffer>);
      const encoder = gpu.device.createCommandEncoder();
      page.frame({ encoder, program, scene, groups, values, width: target[0], height: target[1], fresh: all, advance });
      gpu.device.queue.submit([encoder.finish()]);
    }
    page.paint();
    if (advance) paintBar();
  }

  async function inspect(): Promise<void> {
    if (!gpu || !scene || !program || !page.inspect) return;
    inspecting = true;
    inspectDue = false;
    const probe = new Probe(gpu, scene, program, time, target[0], target[1], pixel());
    try {
      await page.inspect(probe);
    } catch (error) {
      if (!failed && import.meta.env.DEV) console.error(error);
    }
    probe.destroy();
    inspecting = false;
    main.canvas.setAttribute("aria-label", page.label());
    paintBar();
    redraw();
  }

  function aim(): void {
    if (!main.width) return;
    const [w, h] = page.resolution(main);
    target = [Math.max(1, Math.round(w)), Math.max(1, Math.round(h))];
  }

  function resize(): void {
    if (!main.measure()) return;
    aim();
    page.resize?.();
    inspectDue = true;
    paintBar();
    redraw(true);
  }

  function fail(text: string): void {
    failed = text;
    if (!page.offline) {
      note.textContent = text;
      root.classList.add("is-off");
      shell.show("code");
    }
    play.disabled = true;
    setPlaying(false);
    page.clear?.(text);
    paintBar();
  }

  async function start(): Promise<void> {
    gpu = await requestGpu();
    if (!gpu || !main.connect(gpu)) {
      gpu = null;
      fail(NO_GPU);
      if (pending) load(pending);
      return;
    }
    const { device } = gpu;
    void device.lost.then(() => {
      if (failed) return;
      gpu = null;
      fail(LOST_GPU);
    });
    scene = new Scene(gpu, page.options);
    uniform = device.createBuffer({ size: UNIFORM_SIZE, usage: BUFFER.UNIFORM | BUFFER.COPY_DST });
    await page.start?.(gpu, scene);
    if (failed) return;
    aim();
    if (pending) load(pending);
  }

  function local(event: PointerEvent | MouseEvent): [number, number] {
    const r = main.canvas.getBoundingClientRect();
    return [event.clientX - r.left, event.clientY - r.top];
  }

  code.onInput = () => {
    locked = true;
    code.reset.disabled = false;
    window.clearTimeout(editTimer);
    editTimer = window.setTimeout(() => void rebuild(), EDIT_PAUSE_MS);
  };
  code.onReset = () => {
    window.clearTimeout(editTimer);
    const { open } = shell;
    if (pending) load(pending);
    shell.show(open);
    host?.announce("Reset to the section's shader");
  };
  play.addEventListener("click", () => setPlaying(!playing));
  main.canvas.addEventListener("click", (event) => {
    const [x, y] = local(event);
    const at = page.hit ? page.hit(x, y) : ([x / main.width, y / main.height] as const);
    if (at) ctx.setPick(at);
  });
  main.canvas.addEventListener("keydown", (event) => {
    const step: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const d = step[event.key];
    if (!d || (failed && !page.offline)) return;
    event.preventDefault();
    if (page.keys?.(d[0], d[1], event.shiftKey)) return;
    const scale = event.shiftKey ? 10 : 1;
    const p = pixel() ?? [0, 0];
    ctx.setPick([(p[0] + d[0] * scale + 0.5) / target[0], (p[1] + d[1] * scale + 0.5) / target[1]]);
  });
  document.addEventListener("visibilitychange", () => {
    lastNow = 0;
    request();
  });

  shell.show(shell.first);

  return {
    mount(h) {
      host = h;
      h.root.append(root);
      page.mount({ main, tools, panes }, ctx);
      main.canvas.setAttribute("aria-label", page.label());
      new ResizeObserver(resize).observe(root);
      new IntersectionObserver((entries) => {
        onScreen = entries.some((e) => e.isIntersecting);
        lastNow = 0;
        request();
      }).observe(root);
      onStageOpen(() => {
        lastNow = 0;
        request();
      });
      void start();
    },
    apply(preset) {
      pending = preset;
      if (!locked) load(preset);
    },
    focus(ids, on) {
      for (const id of ids) {
        if (!id.startsWith("code:")) continue;
        code.setLive(on || shell.open === "code");
        code.hint(id.slice(5), on);
        root.classList.toggle("is-code-hint", on);
      }
      page.focus?.(ids, on);
    },
  };
}
