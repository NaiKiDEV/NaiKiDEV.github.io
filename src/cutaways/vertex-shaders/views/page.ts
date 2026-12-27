import type { V4 } from "../../shaders/matrix.ts";
import type { PageContext, PageFrame, PageParts, ShaderPage } from "../../shaders/page.ts";
import { PipelineKit } from "../../shaders/pipeline/kit.ts";
import { makeLoupe } from "../../shaders/pipeline/loupe.ts";
import { readPipeline } from "../../shaders/pipeline/read.ts";
import { Probe } from "../../shaders/probe.ts";
import { PipelineView } from "../../shaders/pipeline/view.ts";
import type { ShaderFile } from "../../shaders/preset.ts";
import { FLOATS_PER_VERTEX, frameValues, ring, type FrameValues, type Groups } from "../../shaders/scene.ts";
import { button } from "../../shaders/text.ts";
import { instances, grid, skin, sprites, tube } from "../meshes.ts";
import { SPACES, meshBounds, placeIn, type SpaceId } from "../spaces.ts";
import { Bones } from "./bones.ts";
import { Compare } from "./compare.ts";
import { BACKING, drawImage, makeTools, type Draw, type Records, type Scene, type Tools } from "./kit.ts";
import { VertexPane, type PaneState } from "./pane.ts";
import { clipOf, nearest, output, readVertices, screenOf, stored, towards, type VertexRead } from "./read.ts";
import type { RecordSpec } from "./records.ts";
import { SCENES, type Layout } from "./scenes/index.ts";
import { spacesScene, travel } from "./scenes/spaces.ts";

interface Options {
  readonly layout?: Layout;
  readonly records?: RecordSpec;
  readonly compare?: readonly ShaderFile[];
}

const RECORDS: Readonly<Record<number, () => ArrayBuffer>> = { 3: instances, 4: skin };

export function vertexPage(): ShaderPage {
  let ctx: PageContext;
  let parts: PageParts;
  let pane: VertexPane;
  let view: PipelineView;
  let kit: PipelineKit | null = null;
  let tools: Tools | null = null;
  let compare: Compare | null = null;
  let layout: Layout = "spaces";
  let shown: SpaceId | null = null;
  let records: Records | null = null;
  let read: VertexRead | null = null;
  let vertex = -1;
  let chosen = false;
  let values: FrameValues | null = null;
  let groups: Groups | null = null;
  let bounds: V4[] = [];
  let bounded: Float32Array | null = null;
  let paneDue = true;
  const data = new Map<number, ArrayBuffer>();
  const focus = new Set<string>();
  const free = spacesScene("object", "screen");
  const replay = button("cw-btn", "Run again");

  const scene = (): Scene => (shown ? free : SCENES[layout]);
  const live = (): boolean => read !== null && values !== null && read.values.time === values.time && !ctx.playing;

  function draw(): Draw {
    const w = parts.main.width;
    return {
      tools,
      surface: parts.main,
      canvas: { w, h: parts.main.height },
      scene: ctx.settings(),
      groups,
      values: values ?? frameValues(ctx.settings(), ctx.time, 16, 9),
      motion: ctx.motion,
      read,
      live: live(),
      vertex,
      focus,
      bounds,
      vertices: ctx.scene?.mesh?.count ?? 0,
      phone: w < 560,
      entry: ctx.program?.entries.vertex ?? "",
      records,
      slot: (name) => Math.max(0, read?.outputs.findIndex((o) => o.name === name) ?? 0),
      compare: compare?.result ?? null,
    };
  }

  function paneState(): PaneState {
    return {
      values: values!,
      bounds,
      cull: ctx.settings().cull,
      read,
      live: live(),
      vertex,
      shown: shown ?? (layout === "spaces" ? "clip" : null),
      entry: ctx.program?.entries.vertex ?? "",
    };
  }

  function choose(i: number): void {
    if (i < 0 || !read) return;
    vertex = i;
    chosen = true;
    ctx.setPick(inside(read, i));
    paneDue = true;
    pane.text(paneState(), records, focus);
    ctx.announce(`Vertex ${i % read.vertices}${read.instances > 1 ? ` of copy ${Math.floor(i / read.vertices)}` : ""}`);
  }

  function inside(from: VertexRead, i: number): readonly [number, number] {
    const first = i - (i % 3);
    const spots = [i, first, first + 1, first + 2].map((k) => screenOf(from, k));
    const mean = (k: 0 | 1): number => spots[0]![k] * 0.55 + (spots[1]![k] + spots[2]![k] + spots[3]![k]) * 0.15;
    return [mean(0) / from.values.width, mean(1) / from.values.height];
  }

  function open(id: SpaceId): void {
    if (shown === id || (!shown && layout === "spaces" && id === "clip" && ctx.motion.target("space") === 2)) {
      if (!shown) return;
      shown = null;
      SCENES[layout].enter(ctx.motion);
    } else {
      const from = shown || layout === "spaces" ? undefined : id;
      shown = id;
      travel(ctx.motion, id, from);
    }
    paneDue = true;
    pane.text(paneState(), records, focus);
    ctx.redraw();
    ctx.announce(SPACES.find((s) => s.id === id)!.name);
  }

  const loupe = makeLoupe({ ...({} as PageContext), pick: () => ctx.pick() }, () => view.surface);

  return {
    options: {
      meshes: { ring: () => ring(0.78, 0.3, 28, 12), grid: () => grid(), tube, sprites: () => sprites() },
      data: [
        { binding: 3, build: instances },
        { binding: 4, build: skin },
      ],
    },
    panes: [
      { id: "vertex", label: "Vertex" },
      { id: "pipeline", label: "Pipeline" },
    ],
    mount(p, c) {
      parts = p;
      ctx = c;
      p.main.backing = BACKING;
      pane = new VertexPane(open);
      view = new PipelineView(ctx, {
        onSelect: (id) => {
          view.select(id);
          paneDue = true;
          ctx.redraw();
        },
      });
      p.panes.get("vertex")!.append(pane.root);
      p.panes.get("pipeline")!.append(view.root);
      p.tools.append(replay);
      replay.addEventListener("click", () => {
        shown = null;
        paneDue = true;
        SCENES[layout].enter(ctx.motion);
        pane.text(paneState(), records, focus);
        ctx.redraw(true);
        ctx.announce("Runs again");
      });
    },
    async start(gpu, s) {
      pane.surface.connect(gpu);
      view.surface.connect(gpu);
      const [pipeline, bones] = await Promise.all([PipelineKit.create(gpu, s), Bones.create(gpu, s)]);
      kit = pipeline;
      view.kit = pipeline;
      compare = new Compare(gpu, s, () => ctx.redraw(true));
      tools = await makeTools(gpu, pipeline, bones);
    },
    resolution: (main) => [main.width * main.dpr, main.height * main.dpr],
    resize() {
      pane.surface.measure();
      view.surface.measure();
      paneDue = true;
    },
    open() {
      paneDue = true;
    },
    async built(program) {
      await kit?.prepare(program);
      compare?.settle(program.scene);
      paneDue = true;
    },
    apply(preset) {
      const o = (preset.inspect ?? {}) as Options;
      layout = o.layout ?? "spaces";
      shown = null;
      read = null;
      vertex = -1;
      chosen = false;
      compare?.choose(o.compare ?? null);
      records = null;
      if (o.records) {
        const binding = o.records.binding;
        if (!data.has(binding)) data.set(binding, RECORDS[binding]!());
        records = { spec: o.records, data: data.get(binding)! };
      }
      view.read = null;
      SCENES[layout].enter(ctx.motion);
      paneDue = true;
    },
    frame(f: PageFrame) {
      if (!kit || !tools) return;
      if (f.fresh) {
        if (!kit.encode(f)) return;
        paneDue = true;
      } else kit.begin();
      values = f.values;
      groups = f.groups;
      const mesh = f.scene.mesh?.data ?? null;
      if (mesh && bounded !== mesh) {
        bounded = mesh;
        bounds = meshBounds(mesh, FLOATS_PER_VERTEX);
      }
      compare?.encode(f);
      if (!kit.stage) return;
      tools.pictures.begin(kit.stage);
      tools.painter.begin();
      const pass = parts.main.pass(f.encoder);
      scene().frame?.(pass, draw());
      pass.end();
      if (paneDue) {
        const vertexShown = parts.panes.get("vertex")!.classList.contains("is-shown");
        if (vertexShown) {
          const s = paneState();
          pane.frame(f.encoder, tools.pictures, s, (p, b) => {
            const d = pane.surface.dpr;
            drawImage(p, { ...draw(), surface: pane.surface }, { x: b.x / d, y: b.y / d, w: b.w / d, h: b.h / d });
          });
        } else if (parts.panes.get("pipeline")!.classList.contains("is-shown")) view.frame(f, null, loupe);
      }
      tools.pictures.flush();
      tools.painter.flush();
      kit.flush();
    },
    paint() {
      parts.main.sheet.clear();
      if (!values || !kit?.stage) return;
      scene().paint(parts.main.sheet, draw());
      if (!paneDue) return;
      paneDue = false;
      pane.paint(paneState());
      view.paint(loupe);
    },
    async inspect(probe) {
      if (!kit || !probe.mesh) return;
      if (kit.encoded !== probe.program) {
        ctx.inspect();
        return;
      }
      if (!kit.stage) return;
      const next = await readVertices(kit.stage, probe.mesh.data, probe.frame);
      if (ctx.program !== probe.program) return;
      const total = next.vertices * next.instances;
      if (!chosen || vertex >= total) {
        const at = probe.pick ?? [next.values.width / 2, next.values.height / 2];
        vertex = nearest(next, ctx.settings().cull, (i) => screenOf(next, i), at[0], at[1]);
      }
      chosen = vertex >= 0;
      read = next;
      paneDue = true;
      pane.text(paneState(), records, focus);
      if (chosen) ctx.setPick(inside(next, vertex), false);
      const pixel = new Probe(probe.gpu, probe.scene, probe.program, probe.time, probe.width, probe.height, ctx.pick());
      const pipeline = await readPipeline(pixel, kit).finally(() => pixel.destroy());
      if (ctx.program !== probe.program) return;
      view.read = pipeline;
      compare?.count(pipeline.totals.passed);
      paneDue = true;
      view.paintText();
    },
    hit(x, y) {
      if (!read || !live()) return null;
      const d = draw();
      const s = scene();
      const own = s.hit?.(d, x, y) ?? -1;
      if (own >= 0) choose(own);
      else {
        const panel = s.panels(d).find((p) => x >= p.box.x && y >= p.box.y && x < p.box.x + p.box.w && y < p.box.y + p.box.h);
        if (panel) choose(nearest(read, ctx.settings().cull, (i) => placeIn(panel.space, d.canvas, stored(read!, i, 0, 3), clipOf(read!, i)), x, y, 40));
      }
      return null;
    },
    keys(dx, dy, far) {
      if (read && vertex >= 0 && live()) choose(towards(read, ctx.settings().cull, vertex, dx, dy, far));
      return true;
    },
    picked() {
      const count = ctx?.scene?.mesh?.count ?? 0;
      if (vertex < 0 || !count) return "";
      const copy = Math.floor(vertex / count);
      return ctx.settings().instances > 1 ? `${parts.main.width < 560 ? "" : "Vertex "}${vertex % count}, copy ${copy}` : `Vertex ${vertex}`;
    },
    focus(ids, on) {
      for (const id of ids) {
        if (on) focus.add(id);
        else focus.delete(id);
      }
      if (!values) return;
      pane.text(paneState(), records, focus);
      ctx.redraw();
    },
    clear() {
      replay.disabled = true;
      pane.clear();
      view.clear();
    },
    label() {
      if (!read || vertex < 0) return "Drawing of a mesh. Arrow keys move the picked vertex.";
      const d = draw();
      const clip = output(read, vertex, read.position).map((v) => v.toFixed(2)).join(", ");
      const own = scene().label?.(d);
      return `${own ? `${own}. ` : ""}Vertex ${vertex % read.vertices} of ${read.vertices}, clip position ${clip}. Arrow keys move the picked vertex.`;
    },
  };
}
