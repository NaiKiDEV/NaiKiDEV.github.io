import type { PageContext, PageFrame, PageParts, ShaderPage } from "../../shaders/page.ts";
import { frameValues, type Groups } from "../../shaders/scene.ts";
import type { Box } from "../../shaders/sheet.ts";
import { button } from "../../shaders/text.ts";
import type { Surface } from "../../shaders/surface.ts";
import { TextureView } from "../../shaders/texture-view.ts";
import { particles, quad, rings, values } from "../data.ts";
import { compose, groupOf, indexOf, localOf, product, within, type V3 } from "../layout.ts";
import { FOOT, HEAD, PHONE, type Draw, type Scene } from "./kit.ts";
import { ComputePane } from "./pane.ts";
import { ResultTarget } from "./result.ts";
import { ComputeTool, type ComputeRead } from "./run.ts";
import { makeScenes, type Layout, type Scenes } from "./scenes/index.ts";

interface Options {
  readonly layout?: Layout;
  readonly select?: V3;
}

const same = (a: V3, b: V3): boolean => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

export function computePage(): ShaderPage {
  let ctx: PageContext;
  let parts: PageParts;
  let pane: ComputePane;
  let tool: ComputeTool | null = null;
  let textures: TextureView | null = null;
  let scenes: Scenes | null = null;
  let layout: Layout = "dispatch";
  let read: ComputeRead | null = null;
  let sel: V3 = [0, 0, 0];
  let due = true;
  let ran = false;
  let seeking = false;
  let asideDue = true;
  let groups: Groups | null = null;
  let running = false;
  const result = new ResultTarget();
  const focus = new Set<string>();
  const again = button("cw-btn", "Run again");

  const scene = (): Scene => scenes![layout];

  function sizes(): { dispatch: V3; size: V3 } {
    const c = ctx.settings().compute;
    const held = tool?.held;
    const size = (held?.program === ctx.program ? held?.size : null) ?? ctx.program?.entries.workgroupSize ?? [1, 1, 1];
    return { dispatch: c ? [c.dispatch[0], c.dispatch[1], c.dispatch[2]] : [1, 1, 1], size };
  }

  function draw(): Draw {
    const { main } = parts;
    const { dispatch, size } = sizes();
    const at = within(sel, dispatch, size);
    const local = localOf(at, size);
    const phone = main.width < PHONE;
    const box = target();
    return {
      gpu: ctx.scene!,
      tool: tool!,
      textures: textures!,
      surface: main,
      area: { x: 0, y: HEAD, w: main.width, h: main.height - HEAD - FOOT },
      aside: pane.surface.box("detail"),
      phone,
      scene: ctx.settings(),
      motion: ctx.motion,
      sel: at,
      group: groupOf(at, size),
      local,
      index: indexOf(local, size),
      size,
      dispatch,
      lanes: product(size),
      count: product(dispatch),
      read,
      live: read !== null && read.program === ctx.program && read.time === ctx.time && !running && !due,
      values: box ? frameValues(ctx.settings(), ctx.time, box[0], box[1]) : null,
      focus,
    };
  }

  let lastTarget: readonly [number, number] | null = null;
  const target = (): readonly [number, number] | null => lastTarget;

  function place(d: Draw): { surface: Surface; box: Box } {
    return { surface: scene().place === "main" ? parts.main : pane.surface, box: scene().picture(d) };
  }

  function drawResult(pass: GPURenderPassEncoder, d: Draw): void {
    const { surface, box } = place(d);
    if (result.view) textures!.draw(pass, surface.pixels(box), result.view, { size: result.size, dpr: surface.dpr });
  }

  function runCompute(f: PageFrame): void {
    if (!f.advance && !due) return;
    const own = scene();
    if (own.run) own.run(f);
    else if (f.advance) tool!.advance(f.encoder, f.program, f.groups, f.values.time);
    else tool!.encode(f.encoder, f.program, f.groups, f.values.time, { sel: draw().sel, events: Boolean(own.events) });
    if (own.run) tool!.note(f.program, f.values.time, sel);
    running = f.advance;
    due = false;
    ran = true;
    asideDue = true;
  }

  function select(next: V3, say = true): void {
    seeking = false;
    const { dispatch, size } = sizes();
    const to = within(next, dispatch, size);
    if (same(to, sel)) return;
    sel = to;
    const group = groupOf(to, size);
    if (read && !scene().run && !read.covers(group)) {
      due = true;
      ctx.inspect();
    }
    scene().picked?.(ctx.motion);
    asideDue = true;
    pane.text(draw(), scene());
    ctx.redraw(due);
    if (say) ctx.announce(`Global id ${to.join(", ")}, workgroup ${group.join(", ")}`);
  }

  function begin(): void {
    due = true;
    scene().enter(ctx.motion, ctx.time);
    asideDue = true;
    ctx.redraw(true);
    ctx.inspect();
  }

  return {
    options: {
      meshes: { quad },
      cells: particles,
      image: () => rings(),
      data: [{ binding: 3, build: () => values().slice().buffer }],
    },
    panes: [{ id: "workgroup", label: "Workgroup" }],
    mount(p, c) {
      parts = p;
      ctx = c;
      p.main.backing = { depth: true };
      pane = new ComputePane(() => {
        asideDue = true;
        ctx.redraw();
      });
      p.panes.get("workgroup")!.append(pane.root);
      p.tools.append(again);
      again.addEventListener("click", () => {
        if (!scenes) return;
        begin();
        ctx.announce("Runs again");
      });
      pane.surface.canvas.addEventListener("click", (event) => {
        if (!scenes || !tool) return;
        const r = pane.surface.canvas.getBoundingClientRect();
        const d = draw();
        const at = scene().asideHit?.(d, d.aside, event.clientX - r.left, event.clientY - r.top);
        if (at) select(at);
      });
    },
    async start(gpu, s) {
      pane.surface.connect(gpu);
      tool = new ComputeTool(s);
      [textures, scenes] = await Promise.all([TextureView.create(gpu, { depth: true }), makeScenes(gpu, s)]);
    },
    timed: () => /\bframe\s*\.\s*time\b/.test(ctx.program?.source.code ?? ""),
    resolution(main) {
      if (!scenes || !tool || !ctx.scene) return [main.width, main.height];
      const { surface, box } = place(draw());
      const px = surface.pixels(box);
      lastTarget = [Math.max(1, px.w), Math.max(1, px.h)];
      return lastTarget;
    },
    resize() {
      pane.surface.measure();
      asideDue = true;
    },
    open() {
      asideDue = true;
    },
    async built(program) {
      await Promise.all([tool?.prepare(program), scene().prepare?.(program)]);
      due = true;
      asideDue = true;
    },
    apply(preset) {
      const o = (preset.inspect ?? {}) as Options;
      layout = o.layout ?? "dispatch";
      sel = o.select ?? [0, 0, 0];
      read = null;
      seeking = true;
      pane.apply(scene());
      const program = ctx.program;
      if (program && scene().prepare) {
        void scene().prepare!(program).then(() => {
          due = true;
          ctx.redraw(true);
          ctx.inspect();
        });
      }
      begin();
    },
    frame(f) {
      if (!tool || !textures || !scenes) return;
      groups = f.groups;
      runCompute(f);
      if (f.fresh) result.encode(f, scene().launch);
      textures.begin(tool.rank);
      const d = draw();
      const own = scene();
      const pass = parts.main.pass(f.encoder);
      own.frame?.(pass, d);
      if (own.place === "main") drawResult(pass, d);
      pass.end();
      if (asideDue && pane.surface.width) {
        const side = pane.surface.pass(f.encoder);
        if (own.place === "aside" && pane.open(d.phone)) drawResult(side, d);
        side.end();
      }
      textures.flush();
    },
    paint() {
      const { sheet } = parts.main;
      sheet.clear();
      if (!scenes || !tool || !ctx.program) return;
      const d = draw();
      scene().paint(sheet, d);
      if (!asideDue && !(scene().moves && ctx.motion.busy)) return;
      asideDue = scene().moves === true && ctx.motion.busy;
      pane.paint(d, scene());
    },
    async inspect(probe) {
      if (!tool || !groups) return;
      if (!tool.held && !scene().run) return;
      const own = scene();
      const fresh = ran;
      ran = false;
      running = false;
      const next = await tool.read();
      if (own.collect) await own.collect(probe.program, groups, fresh);
      if (ctx.program !== probe.program || own !== scene()) return;
      read = next;
      asideDue = true;
      const found = seeking && next ? own.seek?.(draw()) : null;
      if (found) select(found, false);
      seeking = false;
      pane.text(draw(), own);
    },
    hit(x, y) {
      if (!scenes || !tool) return null;
      const at = scene().hit?.(draw(), x, y);
      if (at) select(at);
      return null;
    },
    keys(dx, dy, far) {
      if (!scenes || !tool) return true;
      const d = draw();
      const flat = d.dispatch[1] === 1;
      const step: V3 = far
        ? compose(flat ? [Math.max(0, d.group[0] + dx + dy), 0, 0] : [Math.max(0, d.group[0] + dx), Math.max(0, d.group[1] + dy), d.group[2]], d.local, d.size)
        : (scene().step?.(d, dx, dy) ?? [d.sel[0] + dx, d.sel[1] + dy, d.sel[2]]);
      select(step);
      return true;
    },
    picked() {
      if (!scenes || !ctx.program) return "";
      const { dispatch, size } = sizes();
      const g = groupOf(within(sel, dispatch, size), size);
      return `${parts.main.width < PHONE ? "Group" : "Workgroup"} ${dispatch[1] === 1 ? g[0] : `${g[0]}, ${g[1]}`}`;
    },
    focus(ids, on) {
      for (const id of ids) {
        if (on) focus.add(id);
        else focus.delete(id);
      }
      if (!scenes || !tool || !ctx.program) return;
      asideDue = true;
      pane.text(draw(), scene());
      ctx.redraw();
    },
    clear() {
      again.disabled = true;
      pane.clear();
    },
    label() {
      if (!scenes || !tool || !ctx.program) return "Compute dispatch. Arrow keys move the picked invocation.";
      const d = draw();
      return `${scene().label(d)}. Invocation ${d.sel.join(", ")} of workgroup ${d.group.join(", ")} picked. Arrow keys move it, with Shift by a whole workgroup.`;
    },
  };
}
