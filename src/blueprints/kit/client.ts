import "@fontsource-variable/ibm-plex-sans/index.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import { bindCodeBlocks } from "../../lib/copy";
import { activeSection, onStageOpen, openStage, stageVisible } from "../../lib/stage";
import { Board, MORPH_MS, type BoardData } from "./board.ts";
import { Player } from "./player.ts";
import { record, type Hop, type Mark, type Tape } from "./record.ts";
import { Strip } from "./strip.ts";
import type { BlueprintRuntime, Lens, ScenarioMeta } from "./types.ts";

interface Data extends BoardData {
  slug: string;
  sections: { id: string; variant?: string; lens?: Lens; focus?: string[]; play?: string }[];
  scenarios: ScenarioMeta[];
}

const runtimes = import.meta.glob<{ runtime: BlueprintRuntime }>("../*/run.ts");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");

function boot(): void {
  const dataEl = document.getElementById("bp-data");
  const root = document.querySelector<HTMLElement>("[data-bp]");
  const drawing = document.querySelector<SVGSVGElement>("[data-drawing]");
  const stripEl = document.querySelector<SVGSVGElement>("[data-strip]");
  const slider = document.querySelector<HTMLElement>("[data-strip-slider]");
  const playButton = document.querySelector<HTMLButtonElement>("[data-play]");
  const stepButton = document.querySelector<HTMLButtonElement>("[data-step]");
  if (!dataEl || !root || !drawing) return;
  const data = JSON.parse(dataEl.textContent ?? "{}") as Data;
  bindCodeBlocks(root);

  const live = document.querySelector<HTMLElement>("[data-live]");
  const tabs = [...document.querySelectorAll<HTMLButtonElement>("[data-variant]")];
  const lensTabs = [...document.querySelectorAll<HTMLButtonElement>("[data-lens-pick]")];
  const picks = [...document.querySelectorAll<HTMLButtonElement>("[data-pick]")];
  const runButtons = [...document.querySelectorAll<HTMLButtonElement>("[data-run]")];
  const sections = [...document.querySelectorAll<HTMLElement>(".bp-step[data-section]")];

  const board = new Board(drawing, data, () => reduced.matches);
  const canvas = drawing.parentElement;
  let runtime: BlueprintRuntime | null = null;
  const loader = runtimes[`../${data.slug}/run.ts`];
  const ready = loader ? loader().then((m) => void (runtime = m.runtime)) : Promise.resolve();

  let follow = true;
  let panned = 0;
  let homeward = 0;
  let ran = false;
  function pan(ids?: readonly string[]): void {
    if (!canvas) return;
    const roomX = canvas.scrollWidth - canvas.clientWidth;
    const roomY = canvas.scrollHeight - canvas.clientHeight;
    if (roomX <= 1 && roomY <= 1) return;
    const box = board.focusBox(ids);
    const scale = drawing!.clientWidth / data.size.w;
    const lead = ids ? box : board.leadBox();
    const rest = (start: number, size: number, first: number, panel: number): number =>
      !ids && size * scale > panel ? first * scale : (start + size / 2) * scale - panel / 2;
    canvas.scrollTo({
      left: Math.max(0, Math.min(roomX, rest(box.x, box.w, lead.x, canvas.clientWidth))),
      top: Math.max(0, Math.min(roomY, rest(box.y, box.h, lead.y, canvas.clientHeight))),
      behavior: reduced.matches ? "auto" : "smooth",
    });
  }
  canvas?.addEventListener("pointerdown", () => {
    follow = false;
  });

  function track(hop: Hop): void {
    const now = performance.now();
    if (!follow || !player.playing || now - panned < 500) return;
    panned = now;
    pan([hop.from, hop.to]);
  }

  const seen = new Set<number>();
  const player: Player = new Player({
    frame: (frame, animate) => board.show(frame, animate),
    travel: (hop, index, progress) => {
      if (!seen.has(index)) {
        seen.add(index);
        track(hop);
      }
      board.travel(hop, index, progress);
    },
    leave: (index) => {
      seen.delete(index);
      board.land(index, player.loaded?.hops[index]);
    },
    arrive: (hop) => board.flash(hop.to, hop.tone),
    time: (t) => {
      strip?.seek(t);
      describe(t);
    },
    state: (playing, ended) => {
      clearTimeout(homeward);
      if (ran && ended && !playing && follow) homeward = window.setTimeout(() => pan(), 900);
      ran = playing;
      if (playButton) {
        playButton.textContent = playing ? "Pause" : "Play";
        playButton.disabled = !player.loaded;
      }
      if (stepButton) stepButton.disabled = !player.loaded;
    },
  });
  const strip = stripEl ? new Strip(stripEl, { seek: (t) => player.seek(t), name: (id) => board.name(id) }) : null;

  let described = -1;
  function describe(t: number): void {
    const tape = player.loaded;
    if (!slider || !tape) return;
    const { index, count } = player.step;
    if (index === described) return;
    described = index;
    const hop = [...tape.hops].filter((h) => h.t1 <= t + 0.5).sort((a, b) => b.t1 - a.t1)[0];
    slider.setAttribute("aria-valuemax", String(count));
    slider.setAttribute("aria-valuenow", String(index));
    slider.setAttribute("aria-valuetext", hop ? `Step ${index} of ${count}. ${board.name(hop.from)} to ${board.name(hop.to)}: ${hop.label}` : `Start, ${count} steps`);
  }

  function baseMarks(): Map<string, Mark> {
    return new Map(Object.entries(runtime?.marks?.(board.current.id) ?? {}).map(([id, text]) => [id, { text }]));
  }

  function showBase(): void {
    board.showMarks(baseMarks());
    board.showView(runtime?.view?.(board.current.id) ?? {}, false);
  }

  function reveal(el: HTMLElement | undefined): void {
    const row = el?.parentElement;
    if (!el || !row || row.scrollWidth <= row.clientWidth + 1) return;
    row.scrollTo({ left: el.offsetLeft - row.offsetLeft - (row.clientWidth - el.offsetWidth) / 2, behavior: reduced.matches ? "auto" : "smooth" });
  }

  function setLens(lens: Lens): void {
    drawing!.dataset.lens = lens;
    for (const t of lensTabs) t.setAttribute("aria-pressed", String(t.dataset.lensPick === lens));
  }

  const offered = (id: string): boolean => {
    const s = data.scenarios.find((x) => x.id === id);
    return Boolean(s && (!s.variants || s.variants.includes(board.current.id)));
  };

  function offer(): void {
    for (const b of runButtons) b.disabled = !offered(b.dataset.run ?? "");
  }

  function fallback(): string | undefined {
    return offered(loaded) ? loaded : data.scenarios.find((s) => offered(s.id))?.id;
  }

  let loaded = "";
  function select(id: string): void {
    loaded = id;
    for (const b of runButtons) b.setAttribute("aria-pressed", String(b.dataset.run === id));
    reveal(runButtons.find((b) => b.dataset.run === id));
  }

  let request = 0;
  let morphing: Promise<void> = Promise.resolve();
  function clear(): void {
    request += 1;
    player.unload();
    strip?.load(null);
  }

  async function load(id: string, how: "play" | "end"): Promise<void> {
    const token = ++request;
    await ready;
    const runner = runtime?.scenarios[id];
    const meta = data.scenarios.find((s) => s.id === id);
    if (!runner || !meta || !offered(id) || token !== request) return;
    if (how === "play" && drawing!.dataset.lens === "depends" && data.arrows.some((a) => a.kind === "call")) setLens("calls");
    const variant = board.current;
    const tape = await record({
      variant: variant.id,
      tone: meta.tone,
      runner,
      arrow: (arrow) => board.arrow(arrow),
      view: () => runtime?.view?.(variant.id) ?? {},
      marks: baseMarks,
    }).catch((error: unknown) => {
      // A switch of variant takes away the arrows the outdated run still needs.
      if (token === request) throw error;
      return null;
    });
    if (!tape || token !== request) return;
    await morphing;
    if (token !== request) return;
    select(id);
    described = -1;
    follow = true;
    strip?.load(tape);
    player.load(tape, how === "end" || reduced.matches ? "end" : "start");
    if (how === "play" && !reduced.matches) player.play();
  }

  function setVariant(id: string, announce = true): boolean {
    const next = data.variants.find((v) => v.id === id);
    if (!next || next === board.current) return false;
    clear();
    let finish = (): void => {};
    morphing = new Promise((resolve) => {
      finish = resolve;
    });
    board.setVariant(id, () => finish());
    for (const t of tabs) t.setAttribute("aria-pressed", String(t.dataset.variant === id));
    reveal(tabs.find((t) => t.dataset.variant === id));
    for (const p of picks) p.classList.toggle("is-current", p.dataset.pick === id);
    offer();
    showBase();
    pan();
    if (announce && live) live.textContent = next.label;
    return true;
  }

  function pickVariant(id: string): void {
    const scenario = setVariant(id) ? fallback() : undefined;
    if (scenario) void load(scenario, "end");
  }

  for (const t of tabs) t.addEventListener("click", () => pickVariant(t.dataset.variant ?? ""));
  for (const p of picks) p.addEventListener("click", () => pickVariant(p.dataset.pick ?? ""));
  for (const t of lensTabs) t.addEventListener("click", () => setLens((t.dataset.lensPick as Lens) ?? "calls"));
  for (const b of runButtons) b.addEventListener("click", () => void load(b.dataset.run ?? "", "play"));
  playButton?.addEventListener("click", () => (player.playing ? player.pause() : player.play()));
  stepButton?.addEventListener("click", () => player.next());
  slider?.addEventListener("keydown", (e) => {
    if (!player.loaded) return;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") player.next();
    else if (e.key === "ArrowLeft" || e.key === "ArrowDown") player.previous();
    else if (e.key === "Home") player.seek(0);
    else if (e.key === "End") player.seek(player.loaded.length);
    else return;
    e.preventDefault();
  });

  for (const term of document.querySelectorAll<HTMLElement>(".bp-term")) {
    const ids = (term.dataset.term ?? "").split(",").map((s) => s.trim());
    const on = (): void => board.elements(ids).forEach((el) => el.classList.add("is-hover"));
    const off = (): void => board.elements(ids).forEach((el) => el.classList.remove("is-hover"));
    term.addEventListener("pointerenter", on);
    term.addEventListener("pointerleave", off);
    term.addEventListener("focus", on);
    term.addEventListener("blur", off);
    term.addEventListener("click", openStage);
  }

  let active = -2;
  let timer = 0;
  function enter(index: number): void {
    if (index === active) return;
    active = index;
    root!.classList.toggle("is-live", index >= 0);
    sections.forEach((s, i) => s.classList.toggle("is-active", i === index));
    window.clearTimeout(timer);
    const s = data.sections[index];
    if (!s) {
      board.setFocus([]);
      return;
    }
    const switched = s.variant ? setVariant(s.variant, false) : false;
    if (s.lens) setLens(s.lens);
    board.setFocus(s.focus ?? []);
    pan();
    const id = s.play ?? (switched || !player.loaded ? fallback() : undefined);
    if (!id) return;
    const how = s.play && stageVisible() ? "play" : "end";
    timer = window.setTimeout(
      () => {
        if (active === index) void load(id, how);
      },
      how === "end" ? 0 : switched && !reduced.matches ? MORPH_MS + 100 : 300,
    );
  }

  let queued = false;
  const queue = (): void => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      enter(activeSection(sections, active));
    });
  };
  window.addEventListener("scroll", queue, { passive: true });
  window.addEventListener("resize", queue);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) player.pause();
  });
  onStageOpen(() => {
    pan();
    reveal(tabs.find((t) => t.dataset.variant === board.current.id));
    const id = data.sections[active]?.play;
    if (id) void load(id, "play");
  });

  void ready.then(() => {
    if (!player.loaded) showBase();
    const scenario = active < 0 ? fallback() : undefined;
    if (scenario) void load(scenario, "end");
  });
  offer();
  enter(activeSection(sections, active));
}

boot();
