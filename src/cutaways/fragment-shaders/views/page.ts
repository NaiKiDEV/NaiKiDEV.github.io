import type { PageContext, PageFrame, PageParts, ShaderPage } from "../../shaders/page.ts";
import { PipelineKit } from "../../shaders/pipeline/kit.ts";
import { makeLoupe } from "../../shaders/pipeline/loupe.ts";
import { visibleSide } from "../../shaders/pipeline/pixel.ts";
import { readPipeline } from "../../shaders/pipeline/read.ts";
import { PipelineView } from "../../shaders/pipeline/view.ts";
import type { Probe } from "../../shaders/probe.ts";
import { inside } from "../../shaders/sheet.ts";
import { button } from "../../shaders/text.ts";
import { MESHES } from "../meshes.ts";
import { PHONE, around, cellAt, follow, keepInside, nearestSlot, pixelSize, planFor, regionOf, viewOf, type Corner, type Plan, type Point, type View } from "../patch.ts";
import { mapBox, type Draw, type FragmentRead, type Scene } from "./kit.ts";
import { LOUPE } from "./loupe.ts";
import { FragmentPane } from "./pane.ts";
import { readRegion } from "./readback.ts";
import { readSamples } from "./samples.ts";
import { makeScenes, type Layout, type Scenes } from "./scenes/index.ts";
import { fragmentOutputs, shadeAt } from "./shade.ts";

interface Options {
  readonly layout?: Layout;
  readonly grid?: string;
  readonly input?: string;
}

export function fragmentPage(): ShaderPage {
  let ctx: PageContext;
  let parts: PageParts;
  let pane: FragmentPane;
  let view: PipelineView;
  let kit: PipelineKit | null = null;
  let scenes: Scenes | null = null;
  let layout: Layout = "fragments";
  let read: FragmentRead | null = null;
  let plan: Plan | null = null;
  let time = -1;
  let paneDue = true;
  let seen: Point = [-1, -1];
  let seeking = false;
  let moved = false;
  const focus = new Set<string>();
  const replay = button("cw-btn", "Run again");

  const scene = (): Scene => scenes![layout];
  function patchSize(): number {
    const { rows } = scene();
    return rows ? pixelSize(plan!, parts.main.width < PHONE ? Math.round(rows * 0.6) : rows, parts.main.dpr) : plan!.unit;
  }

  function measure(): Plan {
    const { width, height, dpr } = parts.main;
    plan = scenes ? (scene().layout?.(width, height, dpr) ?? planFor(width, height, dpr, scene().plan)) : planFor(width, height, dpr, { across: 200, side: "wide" });
    return plan;
  }

  function lens(settled = false): View {
    const m = ctx.motion;
    const get = (key: string, or: number): number => (settled ? m.target(key, or) : m.get(key, or));
    const [w, h] = plan!.target;
    return viewOf(plan!, scene().rows ? get("zoom", 1) : 0, patchSize(), [get("cx", w / 2), get("cy", h / 2)]);
  }

  function draw(settled = false): Draw {
    const live = read !== null && read.probe.time === time && !ctx.playing;
    return {
      kit: kit!,
      surface: parts.main,
      plan: plan!,
      view: lens(settled),
      scene: ctx.settings(),
      motion: ctx.motion,
      at: ctx.pick(),
      pick: (settled ? null : read?.probe.pick) ?? ctx.pick(),
      read,
      live,
      focus,
      phone: parts.main.width < PHONE,
      source: ctx.program?.source.code ?? "",
      redraw: () => ctx.redraw(),
    };
  }

  function look(jump: boolean): void {
    const pick = ctx.pick();
    if (!pick || !plan || !scene().rows) return;
    seen = pick;
    const m = ctx.motion;
    const size = patchSize();
    const from: Point = jump ? [-1e6, -1e6] : [m.target("cx"), m.target("cy")];
    const [x, y] = jump ? keepInside(plan, size, pick[0] + 0.5, pick[1] + 0.5) : follow(plan, size, from, pick);
    if (jump) {
      m.set("cx", x);
      m.set("cy", y);
    } else {
      m.go("cx", x, 260);
      m.go("cy", y, 260);
    }
  }

  async function readFragment(probe: Probe): Promise<FragmentRead | null> {
    const stage = kit!.stage;
    const pick = probe.pick;
    if (!pick || !stage) return null;
    const d = draw(true);
    const near = around(pick, LOUPE, plan!.target);
    const own = scene();
    const region = own.region ? own.region(d) : own.rows ? regionOf(d.view.source, plan!.target) : null;
    const sampled = own.samples || pane.mode === "samples";
    const [pipeline, loupe, wide, clip, samples, loupeSamples] = await Promise.all([
      readPipeline(probe, kit!),
      readRegion(probe, near),
      region ? readRegion(probe, region) : null,
      stage.readAll(),
      own.samples && region ? readSamples(probe, region) : null,
      sampled ? readSamples(probe, near) : null,
    ]);
    const s = probe.program.scene;
    const cell = loupe ? cellAt(loupe, pick[0], pick[1]) : null;
    const visible = (cell?.slots ?? []).filter((x) => visibleSide(s.cull, x.front));
    const shown = nearestSlot(cell, s.cull, s.depth);
    const outputs = fragmentOutputs(probe.program.source.code);
    const shaded = await shadeAt(probe, s.blend !== "off" ? visible.map((x) => x.triangle) : shown ? [shown.triangle] : [], outputs);
    const { slots } = stage;
    const { position } = stage.tool.plan;
    return {
      probe,
      pipeline,
      loupe,
      region: wide,
      loupeSamples,
      samples,
      shown,
      visible,
      outputs,
      shaded,
      offset: [shown && Math.abs(shown.quad[0]) > 0.5 ? 1 : 0, shown && Math.abs(shown.quad[1]) > 0.5 ? 1 : 0],
      clip(vertex): Corner {
        const at = (vertex * slots + position) * 4;
        return [clip[at] ?? 0, clip[at + 1] ?? 0, clip[at + 2] ?? 0, clip[at + 3] ?? 1];
      },
    };
  }

  const loupe = makeLoupe({ ...({} as PageContext), pick: () => ctx.pick() }, () => view.surface);
  const shownPane = (id: string): boolean => parts.panes.get(id)!.classList.contains("is-shown");

  function settle(next: FragmentRead): boolean {
    if (!seeking) return false;
    const [x, y] = next.probe.pick!;
    const found = scene().seek?.(next, { ...draw(true), read: next, live: true });
    if (found === undefined && scene().seek) return false;
    seeking = false;
    if (!found || (found[0] === x && found[1] === y)) return false;
    const [w, h] = plan!.target;
    ctx.setPick([(found[0] + 0.5) / w, (found[1] + 0.5) / h]);
    look(true);
    return true;
  }

  function begin(): void {
    scene().enter(ctx.motion);
    look(true);
    paneDue = true;
    ctx.redraw(true);
  }

  return {
    options: { meshes: MESHES, mipmaps: true },
    panes: [
      { id: "pixel", label: "Pixel" },
      { id: "pipeline", label: "Pipeline" },
    ],
    mount(p, c) {
      parts = p;
      ctx = c;
      pane = new FragmentPane(() => {
        paneDue = true;
        if (pane.mode === "samples" && !read?.loupeSamples) ctx.inspect();
        ctx.redraw();
      });
      view = new PipelineView(ctx, {
        onSelect: (id) => {
          view.select(id);
          paneDue = true;
          ctx.redraw();
        },
      });
      p.panes.get("pixel")!.append(pane.root);
      p.panes.get("pipeline")!.append(view.root);
      p.tools.append(replay);
      replay.addEventListener("click", () => {
        if (!scenes) return;
        begin();
        ctx.announce("Runs again");
      });
    },
    async start(gpu, s) {
      view.surface.connect(gpu);
      kit = await PipelineKit.create(gpu, s);
      view.kit = kit;
      scenes = makeScenes(gpu, s);
    },
    resolution: () => measure().target,
    resize() {
      pane.surface.measure();
      view.surface.measure();
      look(true);
      paneDue = true;
    },
    open() {
      paneDue = true;
    },
    async built(program) {
      await Promise.all([kit?.prepare(program), scene().prepare?.(program)]);
      paneDue = true;
    },
    apply(preset) {
      const o = (preset.inspect ?? {}) as Options;
      layout = o.layout ?? "fragments";
      read = null;
      view.read = null;
      measure();
      pane.apply(o.grid, o.input, scene().detail);
      seeking = true;
      begin();
      const program = ctx.program;
      if (program && scene().prepare) {
        void scene().prepare!(program).then(() => {
          ctx.redraw(true);
          ctx.inspect();
        });
      }
    },
    frame(f: PageFrame) {
      if (!kit || !plan) return;
      const pick = ctx.pick();
      if (pick && (pick[0] !== seen[0] || pick[1] !== seen[1])) {
        seen = pick;
        look(false);
      }
      if (f.fresh) {
        if (!kit.encode(f)) return;
        time = f.values.time;
        paneDue = true;
      } else kit.begin();
      const d = draw();
      scene().encode?.(f, d);
      const pass = parts.main.pass(f.encoder);
      scene().frame(pass, d);
      pass.end();
      if (paneDue && shownPane("pipeline")) view.frame(f, null, loupe);
      kit.flush();
    },
    paint() {
      parts.main.sheet.clear();
      if (!kit?.full || !plan) return;
      const d = draw();
      scene().paint(parts.main.sheet, d);
      const moving = d.phone && ctx.motion.busy;
      const last = moved && !moving;
      moved = moving;
      if (!paneDue && !moving && !last) return;
      paneDue = false;
      if (shownPane("pixel")) pane.paint(d, scene());
      if (shownPane("pipeline")) view.paint(loupe);
    },
    async inspect(probe) {
      if (!kit) return;
      if (kit.encoded !== probe.program) {
        ctx.inspect();
        return;
      }
      const at = scene();
      const [next] = await Promise.all([readFragment(probe), at.collect?.(probe.program)]);
      if (ctx.program !== probe.program || at !== scene() || !next) return;
      if (settle(next)) return;
      read = next;
      view.read = next.pipeline;
      await at.inspect?.(next, draw());
      paneDue = true;
      pane.text(draw());
      view.paintText();
    },
    hit(x, y) {
      if (!plan) return null;
      seeking = false;
      const d = draw();
      const [w, h] = plan.target;
      if (scene().rows && plan.side && inside(mapBox(d), x, y)) {
        const b = mapBox(d);
        return [(x - b.x) / b.w, (y - b.y) / b.h];
      }
      const at = scene().hit ? scene().hit!(d, x, y) : inside(plan.picture, x, y) ? ([d.view.source.x + (x - plan.picture.x) / d.view.scale, d.view.source.y + (y - plan.picture.y) / d.view.scale] as const) : null;
      return at ? [at[0] / w, at[1] / h] : null;
    },
    picked() {
      const p = ctx?.pick();
      return p ? `Pixel ${p[0]}, ${p[1]}` : "";
    },
    focus(ids, on) {
      for (const id of ids) {
        if (on) focus.add(id);
        else focus.delete(id);
      }
      if (!kit || !plan) return;
      paneDue = true;
      pane.text(draw());
      ctx.redraw();
    },
    clear() {
      replay.disabled = true;
      pane.clear();
      view.clear();
    },
    label() {
      const p = ctx?.pick();
      if (!read || !p || !plan) return "Render of a mesh. Arrow keys move the picked pixel.";
      const own = scene().label?.(draw());
      return `${own ? `${own}. ` : ""}Pixel ${p[0]}, ${p[1]}${read.shown ? `, triangle ${read.shown.triangle}` : ", no triangle"}. Arrow keys move the picked pixel.`;
    },
  };
}
