import "./instrument.css";
import { onStageOpen, stageVisible } from "../../lib/stage";
import type { GutterMark, Instrument, InstrumentHost } from "../kit/types";
import type { Row } from "./compare.ts";
import { firstRow, headingsOf, marksFor } from "./describe.ts";
import { button, el } from "./dom.ts";
import { markLines, onCaret } from "./editor-link.ts";
import { paintHcl } from "./highlight.ts";
import { legend } from "./legend.ts";
import { apply as applyPlan, refreshOnly, type Change, type Inspection, type RealObject, type State, type World } from "./model.ts";
import { renderInfra, renderState, type PanelData } from "./panels.ts";
import { logLines, planLines, summary, type Line } from "./plan-text.ts";
import { editObject, seed, type Neighbour, type TerraformPreset } from "./project.ts";
import { RESOURCES } from "./provider.ts";
import { race, type Mode, type Race } from "./runs.ts";
import { RunsView } from "./runs-view.ts";
import { sceneOf, type Scene, type SceneInput } from "./scene.ts";
import { SheetView } from "./sheet-view.ts";
import { filmOf, refreshFilm, type Film } from "./timeline.ts";

const FILE = "main.tf";

type View = "sheet" | "plan" | "log" | "runs";

const VIEWS: readonly { readonly id: View; readonly label: string }[] = [
  { id: "sheet", label: "Drawing" },
  { id: "plan", label: "Plan" },
  { id: "log", label: "Last apply" },
  { id: "runs", label: "Two runs" },
];

const TONE: Partial<Record<Change["action"], GutterMark["tone"]>> = { create: "hit", update: "run", replace: "error", delete: "error", read: "warn", forget: "dim" };

interface Playing {
  readonly film: Film;
  readonly before: Scene;
  readonly after: Scene;
  readonly race: Race | null;
  readonly done: string;
  readonly doing: string;
}

function createInstrument(): Instrument<TerraformPreset> {
  let host: InstrumentHost | null = null;
  let text = "";
  let name = "";
  let state: State = { serial: 0, lineage: "", resources: [], outputs: {} };
  let world: World = { objects: [], generation: 0 };
  let beside: { spec: Neighbour; state: State } | null = null;
  let gone: readonly RealObject[] = [];
  let scene: Scene | null = null;
  let good: Inspection | null = null;
  let playing: Playing | null = null;
  let queued: (() => void) | null = null;
  let chosen = "";
  let lit = new Set<string>();
  let focusIds: readonly string[] = [];
  let mode: Mode = "lock";
  let view: View = "plan";
  let log: readonly Line[] = [];
  let raced: { text: string; from: { state: State; world: World }; to: { state: State; world: World } } | null = null;
  let raf = 0;
  let step = "";
  let marked: readonly number[] | null = null;
  let editing = false;
  const dirty = { state: true, infra: true };
  const still = window.matchMedia("(prefers-reduced-motion: reduce)");
  const narrow = window.matchMedia("(max-width: 1000px)");

  const root = el("div", "tf");
  const status = el("p", "tf-status");
  const applyBtn = button("tl-btn", "Apply", () => runApply());
  const refreshBtn = button("tl-btn", "Refresh only", () => runRefresh());
  const head = el("div", "tf-head");
  head.append(applyBtn, refreshBtn, status);

  const sheet = new SheetView((key) => pick(key), () => wake());
  const tabs = VIEWS.map((v) => {
    const b = button("tl-tab", v.label, () => show(v.id));
    b.dataset.view = v.id;
    return b;
  });
  const tabBar = el("div", "tf-tabs");
  tabBar.append(...tabs);
  const editBtn = button("tl-btn tl-btn-small", "Change in console", () => outside("edit"));
  const deleteBtn = button("tl-btn tl-btn-small", "Delete in console", () => outside("delete"));
  const runBtn = button("tl-btn tl-btn-small", "Run both", () => runRace(true));
  const extra = el("div", "tf-extra");
  extra.append(editBtn, deleteBtn, runBtn);
  const lines = el("div", "tf-lines");
  lines.tabIndex = 0;
  lines.setAttribute("role", "region");
  const runs = new RunsView((m) => {
    mode = m;
    runs.mode(m);
    runRace(true);
  });
  const detail = el("div", "tf-detail");
  detail.append(lines, runs.root);
  const bar = el("div", "tf-bar");
  bar.append(tabBar, extra);
  root.append(head, sheet.root, legend(), bar, detail);

  const statePanel = el("div", "tf-panel");
  const infraPanel = el("div", "tf-panel");

  const input = (): SceneInput => ({
    main: { name: name || "main.tf", text, state },
    beside: beside ? { name: beside.spec.name, text: beside.spec.text, state: beside.state } : null,
    world,
    last: good,
  });

  const rowAt = (key: string): Row | null => scene?.rows.find((r) => r.key === key) ?? null;

  function wake(): void {
    if (!raf) raf = requestAnimationFrame(tick);
  }

  function tick(): void {
    raf = 0;
    const now = performance.now();
    if (playing && sheet.sheet.over(now)) finish(true);
    if (!playing && queued && !sheet.sheet.gliding(now)) {
      const next = queued;
      queued = null;
      next();
    }
    if (playing) follow(sheet.sheet.time(now));
    sheet.sheet.draw(now, sheet.scrolled, chosen, lit, sheet.over);
    if (playing || queued || sheet.sheet.busy(now)) wake();
  }

  function follow(t: number): void {
    if (!playing) return;
    if (playing.race) runs.at(t);
    const key = playing.film.jobs.map((j) => (t >= j.end ? 2 : t >= j.start ? 1 : 0)).join("");
    if (key === step) return;
    step = key;
    log = logLines(playing.before, playing.film, t);
    if (view !== "log") return;
    write(log);
    lines.scrollTop = lines.scrollHeight;
  }

  function finish(animate: boolean): void {
    const p = playing;
    if (!p) return;
    playing = null;
    step = "";
    log = [...logLines(p.before, p.film, Infinity), { text: p.done, tone: p.done.startsWith("Error") ? "error" : "plain" }];
    if (p.race) runs.at(Infinity);
    present(p.after, animate);
    if (view === "log") lines.scrollTop = lines.scrollHeight;
  }

  function settle(): void {
    queued = null;
    finish(false);
  }

  function write(items: readonly Line[]): void {
    lines.replaceChildren(
      ...items.map((l) => {
        const n = el("div", "tf-line", l.text);
        n.dataset.tone = l.tone;
        if (l.full && l.full !== l.text) n.title = l.full;
        return n;
      }),
    );
  }

  function headings(held: boolean): void {
    if (scene) sheet.sheet.label(headingsOf(scene, FILE, state.serial, held ? (playing?.race && playing.race.mode === "open" ? "no lock" : "locked") : ""));
  }

  function present(next: Scene, animate: boolean): void {
    scene = next;
    if (next.main.inspection.blocks) good = next.main.inspection;
    const p = next.main.plan;
    if (!rowAt(chosen)) chosen = firstRow(next.rows);
    sheet.sheet.show(next, animate && !still.matches && stageVisible() ? performance.now() : null);
    sheet.describe(next);
    status.textContent = summary(p);
    status.dataset.error = String(p.errors.length > 0);
    headings(false);
    dirty.state = dirty.infra = true;
    fillPanels();
    mark();
    host?.refresh();
    wake();
  }

  function render(animate = true): void {
    settle();
    present(sceneOf(input()), animate);
  }

  function update(): void {
    sheet.choose(chosen);
    const row = rowAt(chosen);
    const live = Boolean(row && row.band === 0 && row.mode === "managed" && row.state?.look !== "slot" && row.values.real && row.address);
    editBtn.disabled = !live || !RESOURCES[row?.type ?? ""]?.edit;
    deleteBtn.disabled = !live;
    if (row) {
      editBtn.setAttribute("aria-label", `${RESOURCES[row.type]?.edit?.label ?? "Change"} of ${row.address || row.object} outside Terraform`);
      deleteBtn.setAttribute("aria-label", `Delete ${row.address || row.object} outside Terraform`);
    }
    if (!scene) return;
    lines.setAttribute("aria-label", view === "log" ? "Last apply" : `Plan for ${row?.address || row?.object || "main.tf"}`);
    if (view === "log") write(log.length ? log : [{ text: "Nothing applied yet", tone: "dim" }]);
    else write(planLines(row, row?.band ? { ...scene.main.plan, errors: [], outputs: [] } : scene.main.plan));
  }

  function sendMarks(): void {
    if (host && marked) markLines(host, FILE, marked, editing);
    marked = null;
    editing = false;
  }

  function mark(): void {
    const found = marksFor(scene?.rows ?? [], text, chosen, focusIds);
    lit = found.rows;
    if (!marked) queueMicrotask(sendMarks);
    marked = found.lines;
    update();
    wake();
  }

  function pick(key: string): void {
    chosen = key;
    focusIds = [];
    if (view !== "sheet") show("plan");
    mark();
  }

  function show(next: View): void {
    view = next;
    root.dataset.view = next;
    for (const t of tabs) t.setAttribute("aria-pressed", String(t.dataset.view === next));
    update();
  }

  function fillPanels(): void {
    const data: PanelData = { state, world, gone, beside: beside ? { name: beside.spec.name, state: beside.state } : null };
    if (dirty.state && !host?.panel("state")?.hidden) {
      dirty.state = false;
      renderState(statePanel, data);
    }
    if (dirty.infra && !host?.panel("infra")?.hidden) {
      dirty.infra = false;
      renderInfra(infraPanel, data, { edit: (address) => edit(address), remove: (obj) => remove(obj) });
    }
  }

  function play(p: Playing): void {
    playing = p;
    log = [];
    step = "";
    if (still.matches || !stageVisible()) {
      finish(false);
      return;
    }
    sheet.sheet.play(p.film, performance.now());
    status.textContent = p.doing;
    status.dataset.error = "false";
    headings(true);
    wake();
  }

  function runApply(): void {
    settle();
    const before = scene;
    const from = input();
    const result = applyPlan({ text, state, world });
    host?.edited();
    if (!result || !before) {
      host?.announce("The plan has errors, nothing was applied");
      return;
    }
    const plan = before.main.plan;
    state = result.state;
    world = result.world;
    gone = [];
    const after = sceneOf({ ...from, main: { ...from.main, state }, world });
    host?.announce(result.message);
    show(narrow.matches ? view : "log");
    play({ film: filmOf(before, after, plan, result), before, after, race: null, done: result.message, doing: "Applying" });
  }

  function runRefresh(): void {
    settle();
    const before = scene;
    const from = input();
    const result = refreshOnly(state, world);
    state = result.state;
    gone = [];
    host?.edited();
    host?.announce(result.changed ? `State updated from ${result.changed} changed ${result.changed === 1 ? "object" : "objects"}` : "State already matched");
    if (!before) return;
    const after = sceneOf({ ...from, main: { ...from.main, state } });
    play({ film: refreshFilm(before, after), before, after, race: null, done: "Apply complete! Resources: 0 added, 0 changed, 0 destroyed.", doing: "Refreshing state" });
  }

  function runRace(byHand: boolean): void {
    settle();
    if (byHand && raced && raced.text === text && raced.to.state === state && raced.to.world === world) {
      ({ state, world } = raced.from);
      raced = null;
      runs.set(null);
      present(sceneOf(input()), true);
      show("runs");
      if (still.matches) runRace(true);
      else queued = () => runRace(true);
      wake();
      return;
    }
    const before = scene;
    if (byHand) host?.edited();
    const result = before ? race(input(), before, mode) : null;
    if (!before || !result) {
      runs.set(null);
      host?.announce("The plan has errors, nothing was applied");
      return;
    }
    const from = input();
    raced = { text, from: { state, world }, to: { state: result.state, world: result.world } };
    state = result.state;
    world = result.world;
    gone = [];
    const after = sceneOf({ ...from, main: { ...from.main, state }, world });
    runs.set(result);
    runs.at(0);
    if (!narrow.matches || byHand) show("runs");
    host?.announce(`Run 1 ${result.runs[0].outcome}, run 2 ${result.runs[1].outcome}`);
    play({ film: result.film, before, after, race: result, done: result.runs[0].message, doing: "Two runs on one state" });
  }

  function edit(address: string): void {
    settle();
    world = editObject(world, state, address);
    host?.edited();
    host?.announce(`${address} changed outside Terraform`);
    chosen = `0:${address}`;
    present(sceneOf(input()), true);
  }

  function remove(obj: RealObject): void {
    settle();
    gone = [...gone, obj];
    world = { ...world, objects: world.objects.filter((o) => !(o.type === obj.type && o.id === obj.id)) };
    host?.edited();
    host?.announce(`${obj.id} deleted outside Terraform`);
    present(sceneOf(input()), true);
  }

  function outside(kind: "edit" | "delete"): void {
    settle();
    const row = rowAt(chosen);
    const held = row?.values.state && row.state ? state.resources.find((o) => o.address === row.state?.head) : undefined;
    if (!row || !held) return;
    if (kind === "edit") {
      const key = row.key;
      edit(held.address);
      chosen = rowAt(key) ? key : chosen;
      mark();
      return;
    }
    const obj = world.objects.find((o) => o.type === held.type && o.id === held.id);
    if (obj) remove(obj);
  }

  return {
    mount(h) {
      host = h;
      h.output.replaceChildren(root);
      h.panel("state")?.replaceChildren(statePanel);
      h.panel("infra")?.replaceChildren(infraPanel);
      const watch = new MutationObserver(fillPanels);
      for (const id of ["state", "infra"]) {
        const panel = h.panel(id);
        if (panel) watch.observe(panel, { attributes: true, attributeFilter: ["hidden"] });
      }
      onCaret(FILE, (line) => {
        const row = scene?.rows.find((r) => r.band === 0 && r.lines && line >= r.lines[0] && line <= r.lines[1]);
        if (!row || row.key === chosen || playing) return;
        chosen = row.key;
        focusIds = [];
        editing = true;
        mark();
        sheet.reveal(chosen);
      });
      onStageOpen(() => wake());
      runs.mode(mode);
      show(narrow.matches ? "sheet" : "plan");
    },
    apply(preset) {
      settle();
      text = preset.files[FILE];
      const seeded = seed(preset);
      name = preset.name ?? "";
      state = seeded.state;
      beside = preset.beside && seeded.beside ? { spec: preset.beside, state: seeded.beside } : null;
      gone = seeded.gone;
      good = null;
      log = [];
      focusIds = [];
      chosen = "";
      raced = null;
      runs.set(null);
      const act = preset.play;
      const moving = !still.matches && scene !== null;
      if (act === "outside" && moving) {
        world = seeded.matched;
        gone = [];
        present(sceneOf(input()), true);
        queued = () => {
          world = seeded.world;
          gone = seeded.gone;
          present(sceneOf(input()), true);
        };
      } else {
        world = seeded.world;
        present(sceneOf(input()), scene !== null);
      }
      const racing = act === "lock" || act === "open" || act === "saved";
      if (racing) {
        mode = act;
        runs.mode(act);
        queued = () => runRace(false);
      }
      show(narrow.matches ? "sheet" : racing ? "runs" : "plan");
      wake();
    },
    update(next) {
      text = next[FILE] ?? text;
      focusIds = [];
      editing = true;
      render();
    },
    gutter(file) {
      if (file !== FILE || !scene) return {};
      const out: Record<number, GutterMark> = {};
      const plan = scene.main.plan;
      for (const e of plan.errors) if (e.line) out[e.line] = { tone: "error" };
      for (const c of plan.changes) {
        const tone = c.importing && c.action === "noop" ? "warn" : TONE[c.action];
        if (tone && c.line) out[c.line] = { tone };
      }
      return out;
    },
    paint(file, t) {
      return file === FILE ? paintHcl(t) : t.split("\n").map((l) => [{ text: l }]);
    },
    focus(ids, on) {
      focusIds = on ? [...ids] : [];
      const first = on ? ids.find((i) => i.startsWith("res:")) : undefined;
      const key = first ? `0:${first.slice(4)}` : "";
      if (key && rowAt(key) && !playing) chosen = key;
      if (on && view === "log" && !playing) show("plan");
      mark();
      if (key) sheet.reveal(key);
    },
  };
}

export const instrument = createInstrument();
