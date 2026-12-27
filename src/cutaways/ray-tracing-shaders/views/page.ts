import type { V3 } from "../../shaders/matrix.ts";
import type { PageContext, PageParts, ShaderPage } from "../../shaders/page.ts";
import { assemble } from "../../shaders/program.ts";
import { button, plural } from "../../shaders/text.ts";
import type { Surface } from "../../shaders/surface.ts";
import { TEXTURE, panelImage, sceneModel } from "../scene.ts";
import { FILES } from "../shaders.ts";
import { surveyFrom, type Survey } from "../survey.ts";
import { decode, rigOf, type Rig, type TraceLog } from "../trace.ts";
import { Tracer, cameraRay, launch } from "../walk.ts";
import { FOOT, HEAD, PHONE, fromFlat, say, type Draw, type Places, type Scene } from "./kit.ts";
import { RayPane } from "./pane.ts";
import { DrawnPicture, Picture } from "./picture.ts";
import { Playback } from "./playback.ts";
import { TraceTool } from "./run.ts";
import { SCENES, type Layout } from "./scenes/index.ts";
import { World, mixShot, type Shot } from "./world.ts";

interface Options {
  readonly layout?: Layout;
  readonly ray?: number;
}

const SHOT = "shot";
const UNTRACED = "This code can't be traced step by step.";
const DEFAULT = assemble(FILES).code;

const alike = (a: TraceLog, b: TraceLog): boolean => a.steps.length === b.steps.length && a.steps.every((s, i) => s.kind === b.steps[i]!.kind && s.hit === b.steps[i]!.hit);

export function rayPage(): ShaderPage {
  const model = sceneModel();
  const tracer = new Tracer(model);
  const world = new World(model);
  let ctx: PageContext;
  let parts: PageParts;
  let pane: RayPane;
  let play: Playback;
  let tool: TraceTool | null = null;
  let picture: Picture | null = null;
  let drawn: DrawnPicture | null = null;
  let layout: Layout = "pipeline";
  let color: readonly number[] | null = null;
  let rig: Rig = rigAt(0);
  let survey: Survey | null = null;
  let ms: number | null = null;
  let problem = "";
  let entering = false;
  let traced = "";
  let walked = -1;
  let at: readonly [number, number] = [0, 0];
  let asideDue = true;
  let shots: readonly [Shot, Shot] | null = null;
  const focus = new Set<string>();
  const replay = button("cw-btn", "Replay");

  const scene = (): Scene => SCENES[layout];
  const pristine = (): boolean => !ctx.program || ctx.program.source.code === DEFAULT;

  function rigAt(time: number): Rig {
    return rigOf(cameraRay(0, 0, TEXTURE, time).origin, (x, y) => cameraRay(x, y, TEXTURE, time).direction, TEXTURE);
  }

  function plain(): Draw {
    const { main } = parts;
    return {
      gpu: ctx.gpu !== null,
      area: { x: 0, y: HEAD, w: main.width, h: main.height - HEAD - FOOT },
      aside: pane.surface.box("detail"),
      phone: main.width < PHONE,
      motion: ctx.motion,
      focus,
      model,
      world,
      shot: { eye: [0, 0, 1], at: [0, 0, 0], radius: 1 },
      rig,
      launch: ctx.pick() ?? [0, 0],
      size: TEXTURE,
      log: play.log,
      ray: play.ray,
      clock: play.clock,
      step: play.step,
      from: play.from,
      to: play.to,
      held: play.held,
      survey,
      color,
      ms,
      problem,
    };
  }

  function draw(): Draw {
    const d = plain();
    return { ...d, shot: shots ? mixShot(shots[0], shots[1], ctx.motion.get(SHOT, 1)) : scene().shot(d) };
  }

  function turn(jump: boolean): boolean {
    const next = scene().shot(plain());
    const now = shots && mixShot(shots[0], shots[1], ctx.motion.get(SHOT, 1));
    if (shots && JSON.stringify(shots[1]) === JSON.stringify(next)) return false;
    shots = [jump || !now ? next : now, next];
    ctx.motion.set(SHOT, 1);
    if (!jump && now) ctx.motion.go(SHOT, 1, 650, { from: 0 });
    return !jump && now !== null;
  }

  function enter(): void {
    if (!play.log) return;
    entering = false;
    const moved = turn(false);
    for (const key of ["zoom", "fan"]) ctx.motion.go(key, 1, 900, { from: 0, delay: 250 });
    play.enter(moved ? 500 : 250);
    refresh();
  }

  function refresh(): void {
    asideDue = true;
    if (parts.main.width) words();
    ctx.redraw();
  }

  function words(): void {
    const n = play.log?.steps.length ?? 0;
    pane.text({ ...draw(), clock: play.total, step: n, from: 0, to: n, held: false }, scene());
  }

  function walk(): void {
    at = ctx.pick() ?? at;
    tracer.log = [];
    color = launch(tracer, at[0], at[1], TEXTURE, ctx.time);
    play.log = decode(tracer.log);
    tracer.log = null;
    rig = rigAt(ctx.time);
    walked = ctx.time;
    problem = "";
  }

  function pickAt(u: number, v: number): void {
    ctx.setPick([u, v]);
    if (pristine()) {
      walk();
      turn(false);
      play.begin(Math.min(700, Math.max(320, play.total * 3)));
      refresh();
      const { launch: pixel, log } = draw();
      const end = log?.rays[0]?.end;
      ctx.announce(`Pixel ${pixel.join(", ")}, ${plural(log?.rays.length ?? 0, "ray", "rays")}, ${end?.hit ? `hit on ${model.instances[end.instance]?.name}` : "no hit"}`);
    }
  }

  function hold(index: number): void {
    const s = play.hold(index);
    if (!s) return;
    refresh();
    ctx.announce(say(draw(), s));
  }

  function stepBy(by: number): void {
    const to = play.next(by);
    if (to === null) return;
    if (to === "end") {
      play.settle();
      refresh();
    } else hold(to);
  }

  function choose(index: number): void {
    const ray = play.log?.rays[index];
    if (!ray) return;
    play.own = index;
    turn(false);
    play.begin(900, 0, "ray");
    refresh();
    ctx.announce(`Ray ${index + 1}, ${ray.role}`);
  }

  function press(x: number, y: number, side: boolean): void {
    const d = draw();
    const at = side ? scene().side(d) : scene().main(d);
    const u = (at.image && fromFlat(at.image, d.size, x, y)) ?? (at.world?.plane ? at.world.view.onPlane(rig, at.world.plane, x, y) : null) ?? (side ? null : scene().pick?.(d, x, y)) ?? null;
    if (u) {
      pickAt(u[0], u[1]);
      return;
    }
    const step = scene().step?.(d, x, y, side) ?? null;
    if (step !== null) hold(step);
  }

  function place(pass: GPURenderPassEncoder, surface: Surface, at: Places): void {
    if (at.image) picture!.flat(pass, surface, at.image.box, at.image.crop, !at.image.sharp);
    if (at.world?.plane) picture!.plane(pass, surface, at.world.view, rig, at.world.plane);
  }

  function count(): void {
    if (ctx.gpu || survey || !scene().surveys) return;
    window.setTimeout(() => {
      survey ??= surveyFrom(tracer, TEXTURE, 0);
      refresh();
    }, 60);
  }

  return {
    offline: true,
    options: {
      image: () => panelImage(),
      data: [
        { binding: 3, build: () => model.buffers.nodes },
        { binding: 4, build: () => model.buffers.triangles },
        { binding: 5, build: () => model.buffers.blases },
        { binding: 6, build: () => model.buffers.instances },
      ],
    },
    panes: [{ id: "trace", label: "Trace" }],
    mount(p, c) {
      parts = p;
      ctx = c;
      play = new Playback(ctx.motion, () => scene().scope);
      pane = new RayPane({
        show: refresh,
        ray: choose,
        step: stepBy,
      });
      p.panes.get("trace")!.append(pane.root);
      p.tools.append(replay);
      replay.addEventListener("click", () => {
        enter();
        ctx.announce("Traces the pixel again");
      });
      pane.surface.canvas.addEventListener("click", (event) => {
        const r = pane.surface.canvas.getBoundingClientRect();
        press(event.clientX - r.left, event.clientY - r.top, true);
      });
    },
    async start(gpu, s) {
      pane.surface.connect(gpu);
      tool = new TraceTool(gpu, s);
      picture = await Picture.create(gpu);
    },
    timed: () => /\bframe\s*\.\s*time\b/.test(ctx.program?.source.code ?? ""),
    resolution: () => TEXTURE,
    resize() {
      pane.surface.measure();
      asideDue = true;
      const now = ctx.pick();
      if (!play.log || !now) return;
      if (pristine() && (now[0] !== at[0] || now[1] !== at[1])) {
        walk();
        enter();
      } else words();
    },
    open() {
      asideDue = true;
    },
    async built(program) {
      await tool?.prepare(program);
      traced = "";
      survey = null;
      ms = null;
      if (!pristine()) entering = true;
    },
    apply(preset) {
      const o = (preset.inspect ?? {}) as Options;
      layout = o.layout ?? "pipeline";
      play.own = Math.max(0, (o.ray ?? 1) - 1);
      play.held = false;
      entering = true;
      pane.apply(scene());
      if (!pristine()) return;
      walk();
      enter();
      count();
    },
    frame(f) {
      if (!tool || !picture || !f.scene.computeTexture) return;
      const key = `${f.values.time}`;
      if (traced !== key || f.advance) {
        tool.encode(f.encoder, f.program, f.groups);
        traced = key;
      }
      if (ctx.playing && walked !== f.values.time) {
        if (pristine()) walk();
        else {
          play.log = null;
          color = null;
        }
        play.settle();
        words();
        asideDue = true;
      }
      const d = draw();
      picture.begin(f.scene.computeTexture);
      const pass = parts.main.pass(f.encoder);
      place(pass, parts.main, scene().main(d));
      pass.end();
      if (asideDue && pane.surface.width) {
        const side = pane.surface.pass(f.encoder);
        if (pane.open(d.phone)) place(side, pane.surface, scene().side(d));
        side.end();
      }
      picture.flush();
    },
    paint() {
      const { sheet } = parts.main;
      const d = draw();
      sheet.clear();
      const at = scene().main(d);
      if (drawn && at.image) drawn.draw(sheet, at.image.box, at.image.crop);
      scene().paint(sheet, d, at);
      if (!asideDue && !play.walking) return;
      asideDue = play.walking;
      const side = scene().side(d);
      pane.paint(d, scene(), side, drawn);
      pane.place(d);
    },
    async inspect(probe) {
      if (!tool || !probe.pick) return;
      const { pick, program } = probe;
      const [read, found, spent] = await Promise.all([tool.read(probe, pick), scene().surveys ? tool.survey(probe) : null, scene().surveys ? tool.time(probe) : null]);
      const now = ctx.pick();
      if (ctx.program !== program || !now || now[0] !== pick[0] || now[1] !== pick[1] || ctx.playing) return;
      survey = found ?? survey;
      ms = spent ?? ms;
      if (!read) {
        play.log = null;
        problem = UNTRACED;
        refresh();
        return;
      }
      color = read.color;
      const next = decode(read.events);
      const corners = read.corners.map((c) => c[1]?.v ?? [0, 0, -1, 0]);
      const same = play.log !== null && alike(play.log, next);
      play.log = next;
      problem = "";
      if (!pristine() && next.rays[0]) {
        const eye = [...next.rays[0].origin] as V3;
        rig = rigOf(eye, (x, y) => corners[(y ? 2 : 0) + (x ? 1 : 0)]!.slice(0, 3) as V3, TEXTURE);
      }
      if (entering) enter();
      else if (!same) {
        turn(false);
        play.begin(450);
        refresh();
      } else refresh();
    },
    hit(x, y) {
      press(x, y, false);
      return null;
    },
    keys(dx, dy, far) {
      const [x, y] = ctx.pick() ?? [0, 0];
      const by = far ? 16 : 1;
      const to = (v: number, d: number, size: number): number => (Math.min(size - 1, Math.max(0, v + d * by)) + 0.5) / size;
      pickAt(to(x, dx, TEXTURE[0]), to(y, dy, TEXTURE[1]));
      return true;
    },
    picked() {
      const at = ctx.pick()?.join(", ") ?? "";
      return parts.main.width < PHONE ? at : `Pixel ${at}`;
    },
    focus(ids, on) {
      for (const id of ids) {
        if (on) focus.add(id);
        else focus.delete(id);
      }
      refresh();
    },
    clear() {
      drawn ??= new DrawnPicture(tracer, () => {
        asideDue = true;
        ctx.redraw();
      });
      drawn.start(0);
    },
    label() {
      return `${scene().label(draw())}. Arrow keys move the picked pixel, with Shift by 16.`;
    },
  };
}
