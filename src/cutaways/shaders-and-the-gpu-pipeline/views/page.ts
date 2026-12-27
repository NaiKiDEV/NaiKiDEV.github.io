import type { Gpu } from "../../shaders/gpu.ts";
import { checker, ring, type Scene } from "../../shaders/scene.ts";
import { linear, span } from "../../shaders/motion.ts";
import { OrderTool } from "../../shaders/order.ts";
import type { PageContext, PageFrame, PageParts, ShaderPage } from "../../shaders/page.ts";
import { DRAW_STAGES, drawStage, livePasses, sweep, zoomTo } from "../../shaders/pipeline/draw.ts";
import { PipelineKit } from "../../shaders/pipeline/kit.ts";
import { makeLoupe } from "../../shaders/pipeline/loupe.ts";
import { pictureTextures, pictureValues } from "../../shaders/pipeline/picture.ts";
import { readPipeline } from "../../shaders/pipeline/read.ts";
import { STAGES, frameLine, leadLine, type StageId } from "../../shaders/pipeline/stages.ts";
import { PipelineView } from "../../shaders/pipeline/view.ts";
import type { ShaderPreset } from "../../shaders/preset.ts";
import type { Probe } from "../../shaders/probe.ts";
import type { Program } from "../../shaders/program.ts";
import { readSample } from "../../shaders/samples.ts";
import type { Box } from "../../shaders/sheet.ts";
import { button } from "../../shaders/text.ts";
import { TextureView } from "../../shaders/texture-view.ts";
import { WaveTool, type WaveRead } from "../../shaders/waves.ts";
import { groupExtra } from "./group.ts";
import { lanesExtra, nearestMixed } from "./lanes.ts";
import { bindings, splitBoxes, type Binding } from "./resources.ts";
import { paintMain, type MainState } from "./sheet.ts";

export type Layout = "frame" | "resources" | "bind" | "texture" | "waves" | "order" | "corners";

const ACROSS = 144;
const LEGEND = 20;
const ENTER_MS = 850;
const RUN_MS = 7600;
const CORNER_ZOOM = 26;

export function pipelinePage(): ShaderPage {
  let ctx: PageContext;
  let parts: PageParts;
  let view: PipelineView;
  let kit: PipelineKit | null = null;
  let waves: WaveTool | null = null;
  let order: OrderTool | null = null;
  let textures: TextureView | null = null;
  let layout: Layout = "frame";
  let ordering = false;
  let waving = false;
  let waveRead: WaveRead | null = null;
  let sample: { uv: [number, number]; texture: string } | null = null;
  let stripDue = true;
  let stripFresh = false;
  let bound: Binding[] = [];
  let views: { source: GPUTexture; view: GPUTextureView } | null = null;
  let ratio = 1.7;
  const run = button("cw-btn", "Run the draw");
  const image = checker();

  const stageIndex = (id: StageId): number => (DRAW_STAGES as readonly string[]).indexOf(id);

  function at(): { stage: number; t: number } {
    const hint = view.hintedStage;
    if (hint && stageIndex(hint) >= 0) return { stage: stageIndex(hint), t: 1 };
    const p = Math.max(0.0001, ctx.motion.get("p", 1));
    const stage = Math.min(DRAW_STAGES.length - 1, Math.ceil(p) - 1);
    return { stage, t: span(p - stage, 0, 0.85) };
  }

  function enter(id: StageId): void {
    const k = stageIndex(id);
    if (k < 0) {
      ctx.motion.set("p", DRAW_STAGES.length);
      return;
    }
    ctx.motion.go("p", k + 1, ENTER_MS, { from: k + (k === 0 ? 0.3 : 0), ease: linear });
  }

  function runDraw(): void {
    layout = "frame";
    view.extra = null;
    ctx.motion.go("split", 0, 500);
    ctx.motion.go("zoom", 0, 500);
    view.select("target");
    ctx.motion.go("p", DRAW_STAGES.length, RUN_MS, { from: 0.3, ease: linear });
    ctx.redraw();
    ctx.announce("The draw runs through every stage");
  }

  function select(id: StageId): void {
    layout = id === "compute" ? "texture" : "frame";
    view.extra = null;
    ctx.motion.go("split", id === "compute" ? 1 : 0, 500);
    ctx.motion.go("zoom", 0, 500);
    view.select(id);
    if (id === "compute") void startOrder();
    enter(id);
    stripDue = true;
    ctx.redraw();
    if (view.read) ctx.announce(`${STAGES.find((s) => s.id === id)!.title}: ${frameLine(id, view.read)}`);
  }

  async function startOrder(): Promise<void> {
    const program = ctx.program;
    if (!program?.compute || !order || !(await order.prepare(program))) return;
    ordering = true;
    const c = program.scene.compute!;
    const total = c.dispatch[0] * c.dispatch[1] * c.dispatch[2];
    ctx.motion.go("fill", total + 40, 1900, { from: 0, ease: linear });
    ctx.redraw(true);
    ctx.inspect();
  }

  async function startWaves(): Promise<void> {
    const program = ctx.program;
    if (!program || !waves) return;
    ctx.motion.set("order", 0);
    waving = await waves.prepare(program);
    ctx.redraw(true);
    ctx.inspect();
  }

  function frameBox(): Box {
    const w = parts.main.width;
    const h = parts.main.height - LEGEND;
    const unit = Math.max(1, Math.floor(Math.min(w / target().w, h / target().h) * parts.main.dpr) / parts.main.dpr);
    const full = { w: target().w * unit, h: target().h * unit };
    const base = { x: (w - full.w) / 2, y: (h - full.h) / 2, ...full };
    const k = ctx.motion.get("split");
    if (k <= 0) return base;
    const to = splitBoxes(w, parts.main.height, ratio, hasBuffers()).frame;
    const mix = (a: number, b: number): number => a + (b - a) * k;
    return { x: mix(base.x, to.x), y: mix(base.y, to.y), w: mix(base.w, to.w), h: mix(base.h, to.h) };
  }

  const hasBuffers = (): boolean => layout === "resources" || layout === "bind";

  function target(): { w: number; h: number } {
    const [w, h] = resolution(parts.main.width, parts.main.height);
    return { w, h };
  }

  function resolution(width: number, height: number): readonly [number, number] {
    const unit = Math.max(3, Math.round(width / ACROSS));
    return [Math.floor(width / unit), Math.floor((height - LEGEND) / unit)];
  }

  function source(): Box {
    const { w, h } = target();
    const k = ctx.motion.get("zoom");
    if (k <= 0) return { x: 0, y: 0, w, h };
    const p = ctx.pick() ?? [w / 2, h / 2];
    const sw = w + (CORNER_ZOOM - w) * k;
    const sh = (sw * h) / w;
    const cx = w / 2 + (p[0] + 0.5 - w / 2) * k;
    const cy = h / 2 + (p[1] + 0.5 - h / 2) * k;
    return { x: cx - sw / 2, y: cy - sh / 2, w: sw, h: sh };
  }

  function sampled(): { view: GPUTextureView; size: readonly [number, number]; name: string } | null {
    const scene = ctx.scene;
    if (!scene) return null;
    const written = Boolean(ctx.program?.compute);
    const t = written ? scene.computeTexture! : scene.image;
    if (views?.source !== t) views = { source: t, view: t.createView() };
    return { view: views.view, size: [t.width, t.height], name: sample?.texture ?? (written ? "pattern" : "image") };
  }

  function computeTile(): [number, number] | null {
    const s = ctx.program?.entries.workgroupSize;
    return s ? [s[0], s[1]] : null;
  }

  function state(): MainState {
    const p = at();
    return {
      layout,
      stage: p.stage,
      t: p.t,
      frame: frameBox(),
      source: source(),
      split: ctx.motion.get("split"),
      zoom: ctx.motion.get("zoom"),
      bound: layout === "bind" ? ctx.motion.get("bind", 5) : 5,
      fill: ctx.motion.get("fill"),
      pick: ctx.pick(),
      read: view.read,
      sample,
      image,
      bindings: bound,
      texture: sampled(),
      tile: ctx.program?.compute ? computeTile() : null,
      across: ctx.program?.scene.compute?.dispatch[0] ?? 1,
      boxes: splitBoxes(parts.main.width, parts.main.height, ratio, hasBuffers()),
      waves: waveRead,
    };
  }

  function showMixed(read: WaveRead, pick: readonly [number, number]): void {
    const at = read.at(pick[0], pick[1]).mask === 3 ? null : nearestMixed(read, pick);
    if (at) ctx.setPick([(at[0] + 0.5) / read.width, (at[1] + 0.5) / read.height]);
  }

  async function readGroup(probe: Probe): Promise<void> {
    const c = probe.program.scene.compute;
    const size = probe.program.entries.workgroupSize;
    if (!sample || !c || !size || !textures) {
      view.extra = null;
      return;
    }
    const texel = [0, 1].map((k) => Math.floor((sample!.uv[k]! - Math.floor(sample!.uv[k]!)) * c.texture[k]!)) as [number, number];
    const ranks = ordering ? await order!.read(c.dispatch[0] * c.dispatch[1] * c.dispatch[2]) : null;
    view.extra = groupExtra({
      texel,
      size: c.texture,
      group: [size[0], size[1], size[2]],
      dispatch: c.dispatch,
      rank: ranks?.[Math.floor(texel[0] / size[0]) + Math.floor(texel[1] / size[1]) * c.dispatch[0]] ?? 0,
      texture: () => ctx.scene?.computeTexture?.createView() ?? null,
      textures,
      dpr: view.surface.dpr,
    });
  }

  const loupe = makeLoupe(
    { ...({} as PageContext), pick: () => ctx.pick() },
    () => view.surface,
  );

  return {
    options: { meshes: { ring: () => ring(0.78, 0.3, 28, 12) } },
    panes: [{ id: "pipeline", label: "Pipeline" }],
    mount(p, c) {
      parts = p;
      ctx = c;
      view = new PipelineView(ctx, { onSelect: select });
      p.panes.get("pipeline")!.append(view.root);
      p.tools.append(run);
      run.addEventListener("click", runDraw);
    },
    async start(gpu: Gpu, scene: Scene) {
      view.surface.connect(gpu);
      [kit, textures] = await Promise.all([PipelineKit.create(gpu, scene), TextureView.create(gpu)]);
      view.kit = kit;
      waves = new WaveTool(scene, gpu.subgroupOps);
      order = new OrderTool(scene);
    },
    resolution: (main) => resolution(main.width, main.height),
    resize() {
      view.surface.measure();
      const t = target();
      ratio = t.w / t.h;
      stripDue = true;
    },
    open(pane) {
      if (pane === "pipeline") stripDue = true;
    },
    async built(program: Program) {
      await kit?.prepare(program);
      ordering = false;
      waving = false;
      stripDue = true;
      bound = bindings(program.source.code);
      if (layout === "waves" || layout === "order") waving = Boolean(await waves?.prepare(program));
      if (layout === "texture" && program.compute) ordering = Boolean(await order?.prepare(program));
    },
    apply(preset: ShaderPreset) {
      const o = (preset.inspect ?? {}) as { layout?: Layout; run?: boolean };
      layout = o.layout ?? (preset.stage === "compute" ? "texture" : "frame");
      const stage = (preset.stage as StageId | undefined) ?? "raster";
      view.extra = null;
      waveRead = null;
      sample = null;
      view.read = null;
      view.select(stage);
      const m = ctx.motion;
      m.go("split", layout === "resources" || layout === "bind" || layout === "texture" ? 1 : 0, 600);
      m.go("zoom", layout === "corners" ? 1 : 0, 900);
      if (layout === "bind") {
        m.go("bind", 5, 2600, { from: 0, ease: linear });
        m.go("p", DRAW_STAGES.length, 3600, { from: 3, delay: 2300, ease: linear });
      } else if (o.run) m.go("p", DRAW_STAGES.length, RUN_MS, { from: 0.3, ease: linear });
      else enter(stage);
      if (layout === "texture") void startOrder();
      if (layout === "waves" || layout === "order") void startWaves();
      stripDue = true;
    },
    frame(f: PageFrame) {
      if (!kit || !textures) return;
      if (f.fresh) {
        if (!kit.encode(f)) return;
        if (waving) waves!.encode(f);
        if (ordering) order!.encode(f.encoder, f.program, f.groups);
        stripDue = true;
      } else kit.begin();
      textures.begin(order?.buffer ?? null);
      const s = state();
      const main = parts.main;
      const live = s.t < 1 && layout !== "waves" && layout !== "order";
      if (live) kit.encodeLive(f, livePasses(s.stage), sweep(s.t) * ((f.scene.mesh?.count ?? 0) / 3));
      const d = main.dpr;
      const box = main.pixels(s.frame);
      const triangle = view.read?.trail?.triangle ?? -1;
      const pass = main.pass(f.encoder);
      if ((layout === "waves" || layout === "order") && waving && waves?.view && (layout === "order" || (waveRead?.groups ?? 1) > 0)) {
        const amount = ctx.motion.get("order");
        kit.painter.draw(
          pass,
          box,
          s.source,
          pictureValues({ mode: layout, dpr: d, amount, count: waveRead?.fragments ?? 1, wave: waveRead && s.pick ? waveRead.at(s.pick[0], s.pick[1]).key : 0 }, f.program.scene),
          pictureTextures(kit.full!, waves.view),
        );
        if (layout === "order" && kit.stage) kit.pictures.draw(pass, "points", box, { from: { matrix: zoomTo(s.source, f.width, f.height), origin: "clip" }, color: [1, 1, 1, 1], width: 1.5 * d });
      } else {
        const zoomed = 1 + s.zoom * 1.4;
        drawStage(pass, kit, f, { box, source: s.source, stage: s.stage, t: s.t, dpr: d, mark: 1.5 * d * zoomed, line: 1 * d * zoomed, triangle, live });
      }
      const shownTexture = s.split > 0.02 ? sampled() : null;
      if (shownTexture) {
        const b = s.boxes.texture;
        textures.draw(pass, main.pixels({ ...b, w: b.w * s.split, h: b.h }), shownTexture.view, {
          size: shownTexture.size,
          dpr: d,
          ...(s.tile && ordering ? { tile: s.tile, across: s.across, revealed: s.fill, fresh: 30, grid: ctx.motion.moving("fill") } : {}),
        });
      }
      pass.end();
      if (stripDue) {
        stripDue = false;
        stripFresh = true;
        const t = f.program.compute ? sampled() : null;
        view.frame(f, t ? (p, b) => textures!.draw(p, b, t.view, { size: t.size, dpr: d }) : null, loupe);
      }
      kit.flush();
      textures.flush();
    },
    paint() {
      const running = ctx.motion.moving("p") && !view.hintedStage;
      const s = state();
      const id = running && layout !== "texture" ? DRAW_STAGES[s.stage]! : view.selected;
      if (view.shown !== id) {
        view.show(id);
        stripDue = true;
        ctx.redraw();
      }
      paintMain(parts.main.sheet, s);
      if (stripFresh) view.paint(loupe);
      stripFresh = false;
    },
    async inspect(probe: Probe) {
      if (!kit) return;
      if (kit.encoded !== probe.program) {
        ctx.inspect();
        return;
      }
      const [read, used, groups] = await Promise.all([readPipeline(probe, kit), readSample(probe), waving ? waves!.read() : Promise.resolve(null)]);
      if (ctx.program !== probe.program) return;
      view.read = read;
      sample = used;
      if (groups) {
        const first = waveRead === null;
        waveRead = groups;
        if (first && layout === "waves" && probe.pick) showMixed(groups, probe.pick);
        if (first && layout === "order") ctx.motion.go("order", 1, 2600, { from: 0, ease: linear });
        if (layout === "waves" && probe.pick && groups.groups) view.extra = lanesExtra(groups, probe.pick, view.surface.width < 640);
      }
      if (layout === "texture" && probe.program.compute) await readGroup(probe);
      stripDue = true;
      view.paintText();
    },
    hit(x, y) {
      const b = frameBox();
      if (x < b.x || y < b.y || x >= b.x + b.w || y >= b.y + b.h) return null;
      const s = source();
      const t = target();
      return [(s.x + ((x - b.x) / b.w) * s.w) / t.w, (s.y + ((y - b.y) / b.h) * s.h) / t.h];
    },
    focus(ids, on) {
      if (!ids.some((i) => i.startsWith("stage:"))) return;
      view.hint(ids, on);
      stripDue = true;
      ctx.redraw();
    },
    clear() {
      run.disabled = true;
      view.clear();
    },
    label() {
      const r = view.read;
      if (!r) return "Render of a ring. Arrow keys move the picked pixel.";
      const info = STAGES.find((s) => s.id === view.selected)!;
      return `${info.title} of a draw of a ring: ${frameLine(info.id, r)}. ${leadLine(info.id, r)}. Arrow keys move the picked pixel.`;
    },
  };
}

