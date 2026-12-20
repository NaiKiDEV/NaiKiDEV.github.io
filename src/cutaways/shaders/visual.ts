import "./visual.css";
import type { Visual, VisualHost } from "../kit/types";
import { CodePanel } from "./editor.ts";
import { BUFFER, TEXTURE, requestGpu, type Gpu } from "./gpu.ts";
import { el, type InspectorContext, type InspectorView } from "./inspector.ts";
import { resolveScene, type Panel, type ResolvedScene, type SceneSettings, type ShaderPreset } from "./preset.ts";
import { Probe, encodeFrame } from "./probe.ts";
import { DEPTH_FORMAT, assemble, buildProgram, type Program } from "./program.ts";
import { Scene, UNIFORM_SIZE, frameValues, packFrame, type Groups, type SceneOptions } from "./scene.ts";
import { pipelineView } from "./views/pipeline.ts";

export interface ShaderOptions extends SceneOptions {
  readonly views?: readonly InspectorView[];
}

const MAX_PIXELS = 1_300_000;
const FRAME_MS = 1000 / 30;
const INSPECT_MS = 500;
const EDIT_PAUSE_MS = 450;

const NO_GPU = "This visual needs WebGPU, which this browser doesn't provide.";
const LOST_GPU = "The GPU device stopped responding. Reload the page to start it again.";

function button(cls: string, text: string): HTMLButtonElement {
  const b = el("button", cls, text);
  b.type = "button";
  return b;
}

export function createShaderVisual(options: ShaderOptions = {}): Visual<ShaderPreset> {
  const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const views = options.views?.length ? options.views : [pipelineView()];
  let host: VisualHost | null = null;
  let gpu: Gpu | null = null;
  let failed = "";
  let scene: Scene | null = null;
  let sceneSettings: SceneSettings = {};
  let settings: ResolvedScene = resolveScene();
  let program: Program | null = null;
  let pending: ShaderPreset | null = null;
  let edited = false;
  let playing = !reduced;
  let time = 0;
  let pick: [number, number] = [0.5, 0.5];
  let view: InspectorView = views[0]!;
  let panel: Panel = "inspect";
  let onScreen = false;
  let context: GPUCanvasContext | null = null;
  let uniform: GPUBuffer | null = null;
  let groups: Groups | null = null;
  let depth: GPUTexture | null = null;
  let raf = 0;
  let lastNow = 0;
  let lastDraw = 0;
  let lastInspect = 0;
  let inspecting = false;
  let inspectDirty = true;
  let buildSeq = 0;
  let editTimer = 0;
  let resetCells = true;

  const root = el("div", "shd");
  root.dataset.panel = panel;

  const bar = el("div", "shd-bar");
  const play = button("cw-btn shd-play", playing ? "Pause" : "Play");
  const pickOut = el("span", "shd-readout shd-pickout", "Pixel -");
  const timeOut = el("span", "shd-readout shd-time", "0.00 s");
  bar.append(play, pickOut, timeOut);

  const renderBox = el("div", "shd-render");
  const canvas = el("canvas", "shd-canvas");
  canvas.tabIndex = 0;
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "Render. Arrow keys move the picked pixel.");
  const marker = el("span", "shd-marker");
  marker.setAttribute("aria-hidden", "true");
  const note = el("p", "shd-note");
  renderBox.append(canvas, marker, note);

  const code = new CodePanel();

  const panelTabs = el("div", "shd-tabs");
  panelTabs.setAttribute("role", "tablist");
  panelTabs.setAttribute("aria-label", "Panel");
  const codeTab = button("cw-tab", "Code");
  codeTab.dataset.panel = "code";
  panelTabs.append(codeTab);

  const inspectBox = el("div", "shd-inspect");
  const viewTabs = el("div", "shd-views");
  viewTabs.setAttribute("role", "tablist");
  viewTabs.setAttribute("aria-label", "Inspector");
  const viewBoxes = new Map<InspectorView, HTMLElement>();
  const viewButtons = new Map<InspectorView, HTMLButtonElement[]>();
  for (const v of views) {
    const box = el("div", "shd-view");
    box.dataset.view = v.id;
    viewBoxes.set(v, box);
    const desk = button("cw-tab", v.label);
    const phone = button("cw-tab", v.label);
    phone.dataset.panel = "inspect";
    desk.addEventListener("click", () => showView(v));
    phone.addEventListener("click", () => {
      showView(v);
      setPanel("inspect");
    });
    viewTabs.append(desk);
    panelTabs.append(phone);
    viewButtons.set(v, [desk, phone]);
    inspectBox.append(box);
  }
  inspectBox.prepend(viewTabs);
  inspectBox.classList.toggle("has-views", views.length > 1);
  root.append(bar, renderBox, code.root, panelTabs, inspectBox);

  const ctx: InspectorContext = {
    get gpu() {
      return gpu;
    },
    scene: () => settings,
    setScene(patch) {
      sceneSettings = { ...sceneSettings, ...patch };
      settings = resolveScene(sceneSettings);
      setEdited(true);
      void rebuild();
    },
    pick: () => pixel(),
    setPick(at) {
      if (failed) return;
      pick = [Math.min(0.9999, Math.max(0, at[0])), Math.min(0.9999, Math.max(0, at[1]))];
      paintPick();
      inspectDirty = true;
      request();
    },
    announce: (text) => host?.announce(text),
  };

  function size(): { width: number; height: number } {
    return { width: canvas.width || 1, height: canvas.height || 1 };
  }

  function pixel(): [number, number] | null {
    if (!gpu) return null;
    const { width, height } = size();
    return [Math.min(width - 1, Math.max(0, Math.floor(pick[0] * width))), Math.min(height - 1, Math.max(0, Math.floor(pick[1] * height)))];
  }

  function paintPick(): void {
    marker.style.left = `${pick[0] * 100}%`;
    marker.style.top = `${pick[1] * 100}%`;
    const p = pixel();
    pickOut.textContent = p ? `Pixel ${p[0]}, ${p[1]}` : "Pixel -";
  }

  function setEdited(on: boolean): void {
    edited = on;
    code.reset.disabled = !on;
  }

  function setPanel(p: Panel): void {
    panel = p;
    root.dataset.panel = p;
    codeTab.setAttribute("aria-selected", String(p === "code"));
    for (const [v, [, phone]] of viewButtons) phone!.setAttribute("aria-selected", String(p === "inspect" && v === view));
  }

  function showView(v: InspectorView): void {
    if (v !== view) inspectDirty = true;
    view = v;
    for (const [w, box] of viewBoxes) box.hidden = w !== v;
    for (const [w, [desk, phone]] of viewButtons) {
      desk!.setAttribute("aria-selected", String(w === v));
      phone!.setAttribute("aria-selected", String(panel === "inspect" && w === v));
    }
    request();
  }

  function setPlaying(on: boolean): void {
    playing = on;
    play.textContent = on ? "Pause" : "Play";
    lastNow = 0;
    request();
  }

  function load(preset: ShaderPreset): void {
    code.setFiles(preset.files);
    sceneSettings = preset.scene ?? {};
    settings = resolveScene(sceneSettings);
    if (preset.time !== undefined) time = preset.time;
    if (preset.pick) pick = [preset.pick[0], preset.pick[1]];
    setPlaying((preset.play ?? true) && !reduced && !failed);
    const v = views.find((x) => x.id === preset.view) ?? views[0]!;
    showView(v);
    setPanel(preset.panel ?? "inspect");
    code.markBlock(preset.mark);
    for (const x of views) x.apply?.(preset);
    paintPick();
    resetCells = true;
    void rebuild();
  }

  async function rebuild(): Promise<void> {
    if (!gpu || !scene) return;
    const seq = ++buildSeq;
    if (scene.prepare(settings, resetCells)) groups = null;
    resetCells = false;
    const source = assemble(code.files());
    const result = await buildProgram(gpu, scene, source, settings);
    if (seq !== buildSeq || failed) return;
    if (result.program) {
      program = result.program;
      code.showErrors([]);
    } else {
      code.showErrors(result.errors);
      const first = result.errors[0];
      if (first) host?.announce(first.line > 0 ? `Error on line ${first.line}: ${first.text}` : first.text);
    }
    inspectDirty = true;
    request();
  }

  function running(): boolean {
    return Boolean(gpu && context && onScreen && !document.hidden && !failed);
  }

  function request(): void {
    if (!raf && running()) raf = requestAnimationFrame(tick);
  }

  function tick(now: number): void {
    raf = 0;
    if (!running()) return;
    const dt = lastNow ? Math.min(0.1, (now - lastNow) / 1000) : 0;
    lastNow = now;
    if (playing) time += dt;
    if (!playing || now - lastDraw >= FRAME_MS - 2) {
      draw(playing && dt > 0);
      lastDraw = now;
    }
    inspect(now);
    if (playing) raf = requestAnimationFrame(tick);
  }

  function draw(advance: boolean): void {
    if (!gpu || !scene || !context || !program || !uniform) return;
    const { width, height } = size();
    if (!depth || depth.width !== width || depth.height !== height) {
      depth?.destroy();
      depth = gpu.device.createTexture({ size: [width, height], format: DEPTH_FORMAT, usage: TEXTURE.RENDER_ATTACHMENT });
    }
    if (!groups) groups = scene.groups(uniform);
    gpu.device.queue.writeBuffer(uniform, 0, packFrame(frameValues(program.scene, time, width, height)) as Float32Array<ArrayBuffer>);
    const encoder = gpu.device.createCommandEncoder();
    encodeFrame(encoder, program, scene, groups, context.getCurrentTexture().createView(), depth.createView(), null, 0, advance || !scene.stateful);
    gpu.device.queue.submit([encoder.finish()]);
    timeOut.textContent = `${time.toFixed(2)} s`;
  }

  function inspect(now: number): void {
    if (inspecting || !gpu || !scene || !program) return;
    if (!inspectDirty && (!playing || now - lastInspect < INSPECT_MS)) return;
    if (getComputedStyle(inspectBox).visibility === "hidden") return;
    inspecting = true;
    inspectDirty = false;
    lastInspect = now;
    const { width, height } = size();
    const probe = new Probe(gpu, scene, program, time, width, height, pixel());
    view
      .inspect(probe)
      .catch(() => undefined)
      .finally(() => {
        probe.destroy();
        inspecting = false;
        if (inspectDirty) request();
      });
  }

  function resize(): void {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (rect.width * rect.height * dpr * dpr > MAX_PIXELS) dpr = Math.sqrt(MAX_PIXELS / (rect.width * rect.height));
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      inspectDirty = true;
      paintPick();
      if (!playing) lastNow = 0;
      request();
    }
  }

  function fail(text: string): void {
    failed = text;
    note.textContent = text;
    root.classList.add("is-off");
    play.disabled = true;
    setPlaying(false);
    for (const v of views) v.clear?.(text);
    pickOut.textContent = "Pixel -";
  }

  async function start(): Promise<void> {
    gpu = await requestGpu();
    if (!gpu) {
      fail(NO_GPU);
      return;
    }
    const device = gpu.device;
    void device.lost.then(() => {
      if (!failed) fail(LOST_GPU);
    });
    context = canvas.getContext("webgpu") as GPUCanvasContext | null;
    if (!context) {
      fail(NO_GPU);
      return;
    }
    context.configure({ device, format: gpu.format, alphaMode: "opaque" });
    scene = new Scene(gpu, options);
    uniform = device.createBuffer({ size: UNIFORM_SIZE, usage: BUFFER.UNIFORM | BUFFER.COPY_DST });
    paintPick();
    if (pending) load(pending);
    else request();
  }

  code.onInput = () => {
    setEdited(true);
    window.clearTimeout(editTimer);
    editTimer = window.setTimeout(() => void rebuild(), EDIT_PAUSE_MS);
  };
  code.onReset = () => {
    setEdited(false);
    window.clearTimeout(editTimer);
    if (pending) load(pending);
    host?.announce("Reset to the section's shader");
  };

  play.addEventListener("click", () => setPlaying(!playing));
  codeTab.addEventListener("click", () => setPanel("code"));
  for (const [, [, phone]] of viewButtons) phone!.addEventListener("click", () => request());

  canvas.addEventListener("click", (event) => {
    if (failed) return;
    const rect = canvas.getBoundingClientRect();
    pick = [Math.min(0.9999, Math.max(0, (event.clientX - rect.left) / rect.width)), Math.min(0.9999, Math.max(0, (event.clientY - rect.top) / rect.height))];
    paintPick();
    inspectDirty = true;
    request();
  });
  canvas.addEventListener("keydown", (event) => {
    const step: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const d = step[event.key];
    if (!d || failed) return;
    event.preventDefault();
    const { width, height } = size();
    const scale = event.shiftKey ? 10 : 1;
    pick = [Math.min(0.9999, Math.max(0, pick[0] + (d[0] * scale) / width)), Math.min(0.9999, Math.max(0, pick[1] + (d[1] * scale) / height))];
    paintPick();
    inspectDirty = true;
    request();
  });

  document.addEventListener("visibilitychange", () => {
    lastNow = 0;
    request();
  });

  setPanel(panel);
  showView(view);

  return {
    mount(h) {
      host = h;
      h.root.append(root);
      for (const [v, box] of viewBoxes) v.mount(box, ctx);
      new ResizeObserver(resize).observe(canvas);
      new IntersectionObserver((entries) => {
        onScreen = entries.some((e) => e.isIntersecting);
        lastNow = 0;
        request();
      }).observe(root);
      resize();
      void start();
    },
    apply(preset) {
      pending = preset;
      if (edited) return;
      load(preset);
    },
    focus(ids, on) {
      for (const id of ids) {
        if (id.startsWith("code:")) code.hint(id.slice(5), on);
      }
      for (const v of views) v.focus?.(ids, on);
    },
  };
}
