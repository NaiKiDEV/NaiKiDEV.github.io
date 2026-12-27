import "./instrument.css";
import { onStageOpen, stageVisible } from "../../lib/stage.ts";
import type { GutterMark, Instrument, InstrumentHost } from "../kit/types.ts";
import { BoardView } from "./board-view.ts";
import type { Cell } from "./board.ts";
import { releaseText, resultText, summary, tipFor } from "./describe.ts";
import { HEAD, NARROW } from "./draw.ts";
import { HistoryView } from "./history-view.ts";
import { EMPTY } from "./history.ts";
import type { Light, Target } from "./links.ts";
import { LoomView } from "./loom-view.ts";
import { TEMPLATE_FILES, VALUE_FILES } from "./model.ts";
import { paint } from "./paint.ts";
import { fileOf, lightOf, marksOf, sameTarget } from "./pointing.ts";
import type { FileId, HelmPreset, View } from "./project.ts";
import { Shell, VIEW_LABEL } from "./shell.ts";
import { Snapshot, beforePreset, fromPreset } from "./state.ts";
import { Surface } from "./surface.ts";
import { toV } from "./values.ts";
import { toYaml } from "./yaml.ts";

const HOLD = 520;
const FILES: readonly string[] = [...VALUE_FILES, ...TEMPLATE_FILES];

interface Point {
  readonly target: Target | null;
  readonly cell: Cell | null;
  readonly x: number;
  readonly y: number;
}

const NOWHERE: Point = { target: null, cell: null, x: 0, y: 0 };

function createInstrument(): Instrument<HelmPreset> {
  const reduced = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
  let host: InstrumentHost | null = null;
  let current = new Snapshot({}, "", null);
  let drawn = current;
  let view: View = "manifest";
  let hold = 0;
  let missed: (() => void) | null = null;
  let terms: readonly string[] = [];
  let pointed: Target | null = null;
  let kept: Target | null = null;
  let light: Light | null = null;
  let dims = false;
  let failed = false;
  let untouched = false;
  const marked = new Map<string, string>();

  const board = new BoardView();
  const loom = new LoomView(false);
  const indent = new LoomView(true);
  const history = new HistoryView();
  const active = (): BoardView | LoomView | HistoryView => (view === "values" ? board : view === "manifest" ? loom : view === "indent" ? indent : history);

  const surface = new Surface({
    size: (w, h) => active().size(w, h),
    busy: (now) => stageVisible() && active().busy(now),
    paint(ctx, colors, width, height, cw, scroll, now) {
      active().draw({ ctx, colors, width, height, cw, scroll, now, light, dims });
      if (current.drawable || view === "revisions") return;
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = colors.bg;
      ctx.fillRect(0, HEAD, width, height);
      ctx.globalAlpha = 1;
    },
  });
  const shell = new Shell(surface, { type, run, open, pick, copy });
  const { command } = shell;

  const animates = (): boolean => !reduced?.matches && !document.hidden && stageVisible();
  const clock = (): number | null => (animates() ? performance.now() : null);

  function settle(): void {
    window.clearTimeout(hold);
    shell.waiting(false);
    missed = null;
    pointed = null;
    shell.hideTip();
  }

  function show(before: Snapshot | null, now: number | null, play: HelmPreset["play"] | null = null): void {
    if (view === "revisions") {
      current = current.withHistory();
      const was = before?.withHistory();
      history.show(current.history ?? EMPTY, current.candidate, current.stores, was?.history ? { history: was.history, candidate: play === "write" ? null : was.candidate, stores: was.stores } : null, now);
      shell.revisions(history.labels(), history.selected);
    } else {
      const from = before?.drawable ? before : null;
      if (view === "values") board.show(drawn.board, from?.board ?? null, now);
      else (view === "manifest" ? loom : indent).show(drawn.sheet, from?.sheet ?? null, now, play, surface.visible);
    }
    surface.fit();
    surface.redraw();
  }

  function refresh(): void {
    const r = current.result;
    const values = view === "values";
    shell.report({
      view,
      release: releaseText(r),
      result: resultText(r),
      error: r.error,
      warnings: r.warnings,
      stores: current.stores,
      label: values ? `Merged values from ${board.sources()}` : view === "revisions" ? history.summary() : `${VIEW_LABEL[view]}: ${resultText(r)}`,
      words: values
        ? board
            .stops()
            .map((s) => s.text)
            .join("\n")
        : view === "revisions"
          ? history.summary()
          : r.manifest || r.error,
    });
    shell.legend.show(view, drawn.result.sources, surface.width > 0 && surface.width < NARROW);
    highlight();
  }

  function highlight(shown: string | null = null): void {
    const target = pointed ?? kept;
    light = lightOf(target, terms, drawn, view);
    dims = terms.length > 0 && !target && (view !== "values" || (light?.paths.size ?? 0) > 0);
    const next = marksOf(light, current, untouched);
    for (const file of FILES) {
      const lines = next.get(file) ?? [];
      const key = lines.join(",");
      if ((marked.get(file) ?? "") === key && !(key && file === shown)) continue;
      marked.set(file, key);
      host?.mark(file, lines);
    }
    surface.redraw();
  }

  function announceState(): void {
    const bad = current.result.error !== "";
    if (bad !== failed) host?.announce(bad ? summary(current.result) : "Renders");
    failed = bad;
  }

  function change(next: Snapshot): void {
    settle();
    const before = drawn;
    untouched = false;
    kept = null;
    current = next;
    if (next.drawable) drawn = next;
    show(next.drawable ? before : null, next.drawable ? clock() : null);
    refresh();
    announceState();
  }

  function type(): void {
    host?.edited();
    const gutters = JSON.stringify(current.result.marks);
    change(new Snapshot(current.files, command.value, current.history));
    if (JSON.stringify(current.result.marks) !== gutters) host?.refresh();
  }

  function run(): void {
    if (!current.stores) return;
    settle();
    host?.edited();
    const before = current.withHistory();
    view = "revisions";
    kept = null;
    current = before.execute();
    if (current.drawable) drawn = current;
    surface.scrollTo(0);
    show(before, clock());
    refresh();
    const last = current.history?.revisions.at(-1);
    host?.announce(last ? history.sentence(last.number) : "The release was removed");
  }

  function open(next: View): void {
    settle();
    view = next;
    kept = null;
    show(null, null);
    refresh();
    surface.scrollTo(anchor(null));
  }

  function pick(number: number): void {
    history.pick(number, clock());
    shell.revisions(history.labels(), number);
    surface.fit();
    refresh();
    host?.announce(history.sentence(number));
  }

  function copy(): string {
    if (view !== "values") return drawn.result.manifest;
    return toYaml(toV({ kind: "map", value: null, items: [], entries: drawn.result.values, src: { label: "", file: null, detail: "" }, line: 0, over: null }));
  }

  function anchor(before: Snapshot | null): number {
    if (view !== "manifest" && view !== "indent") return 0;
    return (view === "manifest" ? loom : indent).anchor(surface.height - surface.inset, before?.drawable ? before.sheet : null);
  }

  function begin(p: HelmPreset): void {
    const writes = view === "revisions" && !p.ran;
    const earlier = beforePreset(p);
    const before = earlier ?? (writes ? current : null);
    const go = (): void => {
      shell.waiting(false);
      show(before, performance.now(), p.play ?? (writes ? "write" : null));
    };
    if (p.play || !before?.drawable) {
      go();
      refresh();
      surface.scrollTo(anchor(null));
      return;
    }
    show(null, null);
    refresh();
    surface.scrollTo(anchor(earlier));
    if (view === "revisions") history.show(before.history ?? EMPTY, p.ran ? before.candidate : null, before.stores, null, null);
    else if (view === "values") board.show(before.board, null, null);
    else (view === "manifest" ? loom : indent).show(before.sheet, null, null);
    surface.redraw();
    shell.waiting(true);
    hold = window.setTimeout(go, HOLD);
  }

  function point({ target, cell, x, y }: Point): void {
    const same = sameTarget(target, pointed);
    pointed = target;
    if (!same) highlight();
    shell.showTip(target ? tipFor(target, drawn, board, cell) : [], x, y);
  }

  function locate(e: MouseEvent): Point {
    const box = surface.canvas.getBoundingClientRect();
    const x = e.clientX - box.left;
    const y = e.clientY - box.top;
    const v = active();
    const target = (view !== "revisions" && y <= HEAD) || v.busy(performance.now()) ? null : v.hit(x, y + surface.visible.top, surface.width);
    return { target, cell: view === "values" && target?.kind === "path" ? board.cell(target.path, x, surface.width) : null, x, y };
  }

  function selectTab(file: FileId): void {
    const tab = document.querySelector<HTMLButtonElement>(`[data-tab="${CSS.escape(file)}"]`);
    if (tab && tab.getAttribute("aria-selected") !== "true") tab.click();
  }

  function keep(at: Point): void {
    if (at.target?.kind === "revision") {
      pick(at.target.number);
      return;
    }
    const again = sameTarget(at.target, kept);
    kept = again ? null : at.target;
    point(again ? NOWHERE : at);
    const file = kept ? fileOf(kept, drawn, at.cell) : null;
    if (!file) return;
    selectTab(file);
    highlight(file);
  }

  function step(by: number): void {
    const stops = active().stops();
    const here: Target | null = view === "revisions" ? { kind: "revision", number: history.selected } : (pointed ?? kept);
    const at = stops.findIndex((s) => sameTarget(s.target, here));
    const next = stops[at < 0 ? (by > 0 ? 0 : stops.length - 1) : Math.max(0, Math.min(stops.length - 1, at + by))];
    if (!next) return;
    if (next.target.kind === "revision") {
      pick(next.target.number);
      return;
    }
    surface.reveal(next.y, 18);
    point({ target: next.target, cell: null, x: surface.width * 0.3, y: next.y - surface.visible.top });
    host?.announce(next.text);
  }

  surface.canvas.addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch") return;
    const at = locate(e);
    point(at);
    surface.canvas.style.cursor = at.target ? "pointer" : "default";
  });
  surface.canvas.addEventListener("pointerleave", (e) => {
    if (e.pointerType !== "touch") point(NOWHERE);
  });
  surface.canvas.addEventListener("click", (e) => keep(locate(e)));
  surface.scroller.addEventListener("scroll", shell.hideTip, { passive: true });
  surface.scroller.addEventListener("blur", () => point(NOWHERE));
  surface.scroller.addEventListener("keydown", (e) => {
    const sideways = view === "revisions";
    const by = e.key === "ArrowDown" || (sideways && e.key === "ArrowRight") ? 1 : e.key === "ArrowUp" || (sideways && e.key === "ArrowLeft") ? -1 : 0;
    if (by) {
      e.preventDefault();
      step(by);
    } else if (e.key === "Enter" && pointed) keep({ ...NOWHERE, target: pointed });
    else if (e.key === "Escape" && (pointed || kept)) {
      e.preventDefault();
      kept = null;
      point(NOWHERE);
      highlight();
    }
  });
  onStageOpen(() => {
    const start = missed;
    missed = null;
    start?.();
    surface.redraw();
  });

  return {
    mount(h) {
      host = h;
      h.output.replaceChildren(shell.root);
      surface.observe();
      surface.resize();
    },
    apply(p) {
      settle();
      untouched = true;
      kept = null;
      current = fromPreset(p);
      if (current.drawable) drawn = current;
      view = p.view;
      if (command.value !== p.command) command.value = p.command;
      selectTab(p.tab);
      highlight(p.tab);
      announceState();
      if (animates()) {
        hold = window.setTimeout(() => begin(p));
        return;
      }
      show(null, null);
      refresh();
      surface.scrollTo(anchor(beforePreset(p)));
      if (!reduced?.matches && !stageVisible()) missed = () => begin(p);
    },
    update(next) {
      change(new Snapshot({ ...current.files, ...next }, current.command, current.history));
    },
    gutter(file) {
      const out: Record<number, GutterMark> = {};
      for (const [line, tone] of Object.entries(current.result.marks[file] ?? {})) out[Number(line)] = { tone };
      return out;
    },
    paint,
    focus(ids, on) {
      terms = on ? [...ids] : [];
      highlight();
    },
  };
}

export const instrument = createInstrument();
