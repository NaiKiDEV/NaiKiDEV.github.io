import "./visual.css";
import { onStageOpen, stageVisible } from "../../lib/stage";
import type { Visual, VisualHost } from "../kit/types";
import { paintOf } from "./compose.ts";
import type { Effect } from "./effects.ts";
import type { Entity } from "./entity.ts";
import type { Paint } from "./paint.ts";
import { Panel } from "./panel.ts";
import { Pen } from "./pen.ts";
import { Player } from "./player.ts";
import type { EcsPreset, Show } from "./preset.ts";
import { hintOf, linesOf, sceneText, stepText } from "./readout.ts";
import { C, fire } from "./scene.ts";
import { INPUT } from "./schedule.ts";
import { Tape, finish, type Prepared } from "./session.ts";
import { idShown } from "./slots-view.ts";
import { Stage, type Page } from "./stage.ts";

export interface EcsOptions {
  readonly page: Page;
  readonly seed?: number;
}

const SLICE = 5;
const NARROW = 480;
const FIRST: Record<Page, Show> = { model: "systems", storage: "storage", queries: "query", schedule: "schedule" };

export function createEcsVisual(options: EcsOptions): Visual<EcsPreset> {
  const { page } = options;
  const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const tape = new Tape(options.seed ?? 7);
  const stage = new Stage(page);
  const tokens = new Set<string>();
  let host: VisualHost | null = null;
  let pen: Pen | null = null;
  let player: Player | null = null;
  let kept: Entity | null = null;
  let lost: { x: number; y: number } | null = null;
  let focus: string | null = null;
  let hovered: Entity | null = null;
  let hint = "";
  let show: Show = FIRST[page];
  let slow = page === "queries" || page === "schedule";
  let loading: { preset: EcsPreset; work: Generator<undefined, Prepared> } | null = null;
  let waiting: EcsPreset | null = null;
  let raf = 0;
  let dirty = false;
  let inView = true;
  let labelled = 0;
  let drawn = -1;

  const panel = new Panel(page, {
    show(id) {
      interrupt();
      show = id;
      arrange();
      refresh();
    },
    storage(id) {
      interrupt();
      if (!player || id === player.runner.world.kind) return;
      player.runner.swapWorld(player.runner.world.convert(id));
      player.recount();
      hovered = null;
      arrange();
      refresh();
    },
    cores(n) {
      interrupt();
      if (!player) return;
      player.cores = n;
      player.relayout();
      refresh();
    },
    mode(id) {
      interrupt();
      if (!player) return;
      player.mode = id;
      player.relayout();
      refresh();
    },
    system: focusOn,
    play() {
      const was = player?.playing ?? false;
      interrupt();
      if (!was) player?.start(slow ? pace() : "fast", Infinity, performance.now());
      refresh();
    },
    stepSystem: () => go("step"),
    stepFrame: () => go("frame"),
    slow() {
      const was = player?.playing ?? false;
      interrupt();
      slow = !slow;
      if (was) player?.start(slow ? pace() : "fast", Infinity, performance.now());
      refresh();
    },
    act,
  });
  const { canvas, frame } = panel;

  function track(): void {
    if (!player || kept === null) return;
    const at = stage.world.position(player.runner.world, kept);
    if (at) lost = at;
  }

  function painting(now: number): Paint | null {
    return player && paintOf(player, { kept, lost, hovered, focus, tokens }, now, stage.width < NARROW);
  }

  function arrange(): void {
    if (!player || stage.width < 40) return;
    stage.arrange(stage.width, stage.height, show, player.runner.world.kind === "sparse", stage.width < NARROW);
    player.timed = stage.has(stage.timeline);
    player.lookAhead();
  }

  function resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = frame.clientWidth;
    const h = frame.clientHeight;
    if (!w || !h) return;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    stage.width = w;
    stage.height = h;
    arrange();
    draw(performance.now());
  }

  function draw(now: number): void {
    dirty = false;
    const p = painting(now);
    if (!p || !player || !pen || stage.width < 40) return;
    drawn = player.runner.frame;
    stage.timeline.timeline = player.timeline;
    stage.timeline.domain = player.domain;
    stage.timeline.reference = player.reference;
    const at = player;
    stage.timeline.progress = { bar: (b) => at.barProgress(b, now), wall: (w) => at.wallProgress(w), head: at.head(now) };
    if (player.ledger) {
      const { current } = player.ledger;
      const mid = player.runner.cursor > 0 && !player.fast;
      stage.cost.cost = player.fast ? player.ledger.average() : mid || !player.ledger.last.lookups.sparse ? current : player.ledger.last;
      stage.cost.period = player.fast ? "per frame, average" : "this frame";
    }
    pen.begin(stage.width, stage.height, canvas.width / stage.width);
    stage.draw(pen, p);
    write(p, now);
  }

  function write(p: Paint, now: number): void {
    if (!player) return;
    const { world } = p.runner;
    const lines = linesOf(stage.has(stage.slots) ? { ...p, kept: idShown(p) } : p, hint);
    const unit = p.selected !== null && world.has(p.selected, C.Health);
    panel.set({
      playing: player.playing,
      slow,
      frame: `Frame ${p.runner.frame}`,
      step: stepText(p),
      show,
      kind: world.kind,
      cores: player.cores,
      mode: player.mode,
      system: focus ?? (p.shown && !player.fast ? p.shown.system.name : null),
      lines,
      idToken: tokens.has("id"),
      action: page === "queries" ? "Despawn" : unit && world.has(p.selected!, C.Burning) ? "Remove Burning" : "Add Burning",
      idle: page === "queries" ? p.selected === null || p.runner.buffer(INPUT).length > 0 : !unit,
    });
    if (now <= labelled + 1000 && player.running) return;
    labelled = now;
    panel.describe(sceneText(p, lines.id));
  }

  function awake(): boolean {
    return inView && !document.hidden && stageVisible();
  }

  function refresh(): void {
    dirty = true;
    schedule();
  }

  function schedule(): void {
    if (!raf && pen && awake()) raf = requestAnimationFrame(tick);
  }

  function tick(now: number): void {
    raf = 0;
    if (loading) {
      const until = performance.now() + SLICE;
      while (loading && performance.now() < until) {
        const r = loading.work.next();
        if (r.done) begin(loading.preset, r.value, now);
      }
      schedule();
      return;
    }
    if (!player) return;
    const before = player.running;
    player.advance(now);
    const busy = stage.busy(now);
    const still = player.fast && player.runner.frame === drawn;
    if (dirty || busy || ((player.running || before) && !still)) draw(now);
    if (dirty || busy || player.running) schedule();
  }

  function interrupt(): void {
    if (loading) {
      const { preset, work } = loading;
      begin(preset, finish(work), performance.now());
    }
    if (!player) return;
    player.finish();
    stage.settle();
  }

  function begin(preset: EcsPreset, ready: Prepared, now: number): void {
    loading = null;
    player = new Player(
      ready.runner,
      {
        effect(e: Effect, at: number, length: number) {
          const p = painting(at);
          if (p) stage.effect(p, e, at, length);
        },
        moved: track,
      },
      false,
      page === "storage",
    );
    player.cores = preset.cores ?? 3;
    player.mode = preset.mode ?? "batches";
    kept = ready.selected;
    player.followed = kept;
    lost = null;
    focus = preset.focus ?? null;
    hovered = null;
    hint = "";
    show = preset.show ?? FIRST[page];
    slow = preset.slow ?? (page === "queries" || page === "schedule");
    stage.settle();
    track();
    arrange();
    if (preset.live) player.start("fast", 0, now + 250, ready.until);
    else if (ready.left > 0) player.start(ready.left > 3 ? (page === "schedule" ? "clock" : "frame") : "step", ready.left, now + 350);
    else if (preset.play) player.start(slow ? pace() : "fast", Infinity, now);
    if (reduced) interrupt();
    refresh();
  }

  function pace(): "clock" | "frame" {
    return stage.has(stage.timeline) ? "clock" : "frame";
  }

  function apply(preset: EcsPreset): void {
    if (!stageVisible()) {
      waiting = preset;
      if (player) return;
    } else waiting = null;
    loading = { preset, work: tape.prepare(preset) };
    schedule();
  }

  function focusOn(name: string): void {
    interrupt();
    focus = focus === name ? null : name;
    const s = player?.runner.all.find((x) => x.name === focus);
    if (s && !reduced) player?.replay(s, performance.now());
    refresh();
  }

  function go(kind: "step" | "frame"): void {
    interrupt();
    if (!player) return;
    focus = null;
    const { runner } = player;
    const now = performance.now();
    if (kind === "step") player.start("step", 1, now);
    else player.start(pace(), runner.plan.steps.length - runner.cursor, now);
    const next = runner.next;
    if (reduced) interrupt();
    host?.announce(kind === "frame" ? `Frame ${runner.frame + (reduced ? 0 : 1)}` : next?.kind === "system" ? `${next.system.name} ran` : "Sync point applied the commands");
    refresh();
  }

  function pickAt(event: MouseEvent): { x: number; y: number } {
    const r = canvas.getBoundingClientRect();
    return { x: event.clientX - r.left, y: event.clientY - r.top };
  }

  function act(): void {
    interrupt();
    if (!player || kept === null || !player.runner.world.alive(kept)) return;
    const { runner } = player;
    if (page === "queries") {
      runner.buffer(INPUT).despawn(kept);
      if (show !== "commands") show = "commands";
      arrange();
      host?.announce("Despawn recorded");
    } else {
      const command = fire(runner.world, kept);
      focus = null;
      player.perform(command, performance.now());
      if (reduced) stage.settle();
      host?.announce(command.kind === "add" ? "Burning added" : "Burning removed");
    }
    refresh();
  }

  canvas.addEventListener("click", (event) => {
    const at = pickAt(event);
    const name = stage.systemAt(at.x, at.y);
    if (name) {
      focusOn(name);
      return;
    }
    const p = painting(performance.now());
    if (!p || !player) return;
    const next = stage.pick(p, at.x, at.y);
    if (next === null && stage.under(at.x, at.y) !== stage.world) return;
    kept = next;
    player.followed = kept;
    lost = null;
    track();
    refresh();
  });
  canvas.addEventListener("pointermove", (event) => {
    if (event.pointerType !== "mouse") return;
    const p = painting(performance.now());
    if (!p) return;
    const at = pickAt(event);
    const next = stage.pick(p, at.x, at.y);
    const said = stage.describe(p, at.x, at.y) || hintOf(p, next);
    canvas.style.cursor = next !== null || stage.systemAt(at.x, at.y) ? "pointer" : "";
    if (next === hovered && said === hint) return;
    hovered = next;
    hint = said;
    refresh();
  });
  canvas.addEventListener("pointerleave", () => {
    if (hovered === null && !hint) return;
    hovered = null;
    hint = "";
    refresh();
  });

  return {
    mount(h) {
      host = h;
      h.root.append(panel.root);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      pen = new Pen(ctx);
      new ResizeObserver(resize).observe(frame);
      new IntersectionObserver((entries) => {
        inView = entries[entries.length - 1]?.isIntersecting ?? true;
        schedule();
      }).observe(panel.root);
      document.addEventListener("visibilitychange", schedule);
      onStageOpen(() => {
        const next = waiting;
        waiting = null;
        if (next) apply(next);
        else refresh();
      });
      void document.fonts?.ready.then(refresh);
      resize();
    },
    apply,
    focus(ids, on) {
      for (const id of ids) {
        if (on) tokens.add(id);
        else tokens.delete(id);
      }
      refresh();
    },
  };
}
