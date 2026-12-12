import "@fontsource-variable/ibm-plex-sans/index.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import { bindCodeBlocks } from "../../lib/copy";
import { arrowGeometry, arrowLabelAt, arrowShown, hiddenBox, lerpBox, lerpRegion, markAt, pieceText, piecePaths, regionLabel, regionPath } from "./geometry";
import type { Arrow, Box, BlueprintRuntime, HopOptions, Lens, Piece, Region, RegionPlace, RunContext, ScenarioMeta, Tone, Variant } from "./types";

interface Data {
  slug: string;
  size: { w: number; h: number };
  pieces: Piece[];
  regions: Region[];
  arrows: Arrow[];
  variants: Variant[];
  sections: { id: string; variant?: string; lens?: Lens; focus?: string[]; play?: string }[];
  scenarios: ScenarioMeta[];
}

const runtimes = import.meta.glob<{ runtime: BlueprintRuntime }>("../*/run.ts");
const SVG = "http://www.w3.org/2000/svg";
const MORPH_MS = 700;
const reduced = matchMedia("(prefers-reduced-motion: reduce)");

class AbortedRun extends Error {}

function boot(): void {
  const dataEl = document.getElementById("bp-data");
  const root = document.querySelector<HTMLElement>("[data-bp]");
  const svg = document.querySelector<SVGSVGElement>("[data-drawing]");
  if (!dataEl || !root || !svg) return;
  const data = JSON.parse(dataEl.textContent ?? "{}") as Data;
  bindCodeBlocks(root);

  const variants = new Map(data.variants.map((v) => [v.id, v]));
  const arrowsById = new Map(data.arrows.map((a) => [a.id, a]));
  const piecesById = new Map(data.pieces.map((p) => [p.id, p]));
  const pieceEls = new Map<string, SVGGElement>();
  const regionEls = new Map<string, SVGGElement>();
  const arrowEls = new Map<string, SVGGElement>();
  svg.querySelectorAll<SVGGElement>("[data-piece]").forEach((el) => pieceEls.set(el.dataset.piece ?? "", el));
  svg.querySelectorAll<SVGGElement>("[data-region]").forEach((el) => regionEls.set(el.dataset.region ?? "", el));
  svg.querySelectorAll<SVGGElement>("[data-arrow]").forEach((el) => arrowEls.set(el.dataset.arrow ?? "", el));
  const packets = svg.querySelector<SVGGElement>("[data-packets]");
  const live = document.querySelector<HTMLElement>("[data-live]");
  const tabs = [...document.querySelectorAll<HTMLButtonElement>("[data-variant]")];
  const lensTabs = [...document.querySelectorAll<HTMLButtonElement>("[data-lens-pick]")];
  const picks = [...document.querySelectorAll<HTMLButtonElement>("[data-pick]")];
  const runButtons = [...document.querySelectorAll<HTMLButtonElement>("[data-run]")];
  const sections = [...document.querySelectorAll<HTMLElement>(".bp-step[data-section]")];

  const first = data.variants[0];
  if (!first) return;
  let current: Variant = first;
  const boxes = new Map<string, Box>();
  const places = new Map<string, RegionPlace>();
  for (const p of data.pieces) boxes.set(p.id, first.pieces[p.id] ?? hiddenBox(p.id, data.variants, "pieces"));
  for (const r of data.regions) places.set(r.id, first.regions[r.id] ?? (hiddenBox(r.id, data.variants, "regions") as RegionPlace));

  let runtime: BlueprintRuntime | null = null;
  const loader = runtimes[`../${data.slug}/run.ts`];
  const ready = loader
    ? loader().then((m) => {
        runtime = m.runtime;
        paintMarks();
      })
    : Promise.resolve();

  function drawPiece(id: string): void {
    const el = pieceEls.get(id);
    const box = boxes.get(id);
    const piece = piecesById.get(id);
    if (!el || !box || !piece) return;
    const paths = piecePaths(piece.shape ?? "box", box);
    el.querySelector(".bp-piece-body")?.setAttribute("d", paths.body);
    if (paths.cap) el.querySelector(".bp-piece-cap")?.setAttribute("d", paths.cap);
    const text = pieceText(box, Boolean(piece.sub));
    const label = el.querySelector(".bp-piece-label");
    label?.setAttribute("x", String(text.label.x));
    label?.setAttribute("y", String(text.label.y));
    const sub = el.querySelector(".bp-piece-sub");
    sub?.setAttribute("x", String(text.sub.x));
    sub?.setAttribute("y", String(text.sub.y));
    const mark = el.querySelector(".bp-piece-mark");
    const at = markAt(box);
    mark?.setAttribute("x", String(at.x));
    mark?.setAttribute("y", String(at.y));
  }

  function drawRegion(id: string): void {
    const el = regionEls.get(id);
    const place = places.get(id);
    if (!el || !place) return;
    el.querySelector(".bp-region-shape")?.setAttribute("d", regionPath(place));
    const at = regionLabel(place);
    const label = el.querySelector(".bp-region-label");
    label?.setAttribute("x", String(at.x));
    label?.setAttribute("y", String(at.y));
    label?.setAttribute("text-anchor", at.anchor);
  }

  function drawArrow(a: Arrow): void {
    const el = arrowEls.get(a.id);
    const from = boxes.get(a.from);
    const to = boxes.get(a.to);
    if (!el || !from || !to) return;
    const g = arrowGeometry(from, to, a.bend);
    el.querySelector(".bp-arrow-line")?.setAttribute("d", g.d);
    const label = el.querySelector(".bp-arrow-label");
    if (label) {
      const at = arrowLabelAt(g);
      label.setAttribute("x", String(at.x));
      label.setAttribute("y", String(at.y));
      label.setAttribute("text-anchor", at.anchor);
    }
  }

  function drawAll(): void {
    for (const id of boxes.keys()) drawPiece(id);
    for (const id of places.keys()) drawRegion(id);
    for (const a of data.arrows) drawArrow(a);
  }

  let morph = 0;
  function setVariant(id: string, announce = true): void {
    const next = variants.get(id);
    if (!next || next === current) return;
    stopRun();
    const prev = current;
    current = next;
    const fromBoxes = new Map(boxes);
    const fromPlaces = new Map(places);
    const toBoxes = new Map<string, Box>();
    const toPlaces = new Map<string, RegionPlace>();
    for (const [pid, box] of boxes) {
      const target = next.pieces[pid];
      if (target && !prev.pieces[pid]) fromBoxes.set(pid, target);
      toBoxes.set(pid, target ?? box);
    }
    for (const [rid, place] of places) {
      const target = next.regions[rid];
      if (target && !prev.regions[rid]) fromPlaces.set(rid, target);
      toPlaces.set(rid, target ?? place);
    }
    for (const [pid, el] of pieceEls) {
      el.classList.toggle("is-off", !next.pieces[pid]);
      const piece = piecesById.get(pid);
      const label = el.querySelector(".bp-piece-label");
      if (piece && label) label.textContent = next.labels?.[pid] ?? piece.label;
      const sub = el.querySelector(".bp-piece-sub");
      if (piece?.sub && sub) sub.textContent = next.subs?.[pid] ?? piece.sub;
    }
    const regionsById = new Map(data.regions.map((r) => [r.id, r]));
    for (const [rid, el] of regionEls) {
      const label = el.querySelector(".bp-region-label");
      const region = regionsById.get(rid);
      if (region && label) label.textContent = next.labels?.[rid] ?? region.label;
      el.classList.toggle("is-off", !next.regions[rid]);
      el.classList.toggle("is-quiet", Boolean(next.regions[rid]?.quiet));
    }
    for (const a of data.arrows) {
      const el = arrowEls.get(a.id);
      el?.classList.toggle("is-off", !arrowShown(a, next));
      const label = el?.querySelector(".bp-arrow-label");
      if (label) label.textContent = next.arrowLabels?.[a.id] ?? a.label ?? "";
    }
    for (const t of tabs) t.setAttribute("aria-pressed", String(t.dataset.variant === id));
    for (const p of picks) p.classList.toggle("is-current", p.dataset.pick === id);
    paintFocus();
    marks.clear();
    paintMarks();
    if (announce && live) live.textContent = next.label;

    const token = ++morph;
    const duration = reduced.matches ? 0 : MORPH_MS;
    const start = performance.now();
    const step = (now: number): void => {
      if (token !== morph) return;
      const raw = duration === 0 ? 1 : Math.min(1, (now - start) / duration);
      const t = raw < 0.5 ? 4 * raw * raw * raw : 1 - (-2 * raw + 2) ** 3 / 2;
      for (const [pid, to] of toBoxes) boxes.set(pid, lerpBox(fromBoxes.get(pid) ?? to, to, t));
      for (const [rid, to] of toPlaces) places.set(rid, lerpRegion(fromPlaces.get(rid) ?? to, to, t));
      drawAll();
      if (raw < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function setLens(lens: Lens): void {
    svg!.dataset.lens = lens;
    for (const t of lensTabs) t.setAttribute("aria-pressed", String(t.dataset.lensPick === lens));
  }

  function elementsFor(ids: readonly string[]): Element[] {
    return ids.flatMap((id) => {
      const el = pieceEls.get(id) ?? regionEls.get(id) ?? arrowEls.get(id);
      return el ? [el] : [];
    });
  }

  let focusIds: readonly string[] = [];
  function setFocus(ids: readonly string[]): void {
    focusIds = ids;
    paintFocus();
  }

  function inside(box: Box, place: Box): boolean {
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;
    return cx > place.x && cx < place.x + place.w && cy > place.y && cy < place.y + place.h;
  }

  function paintFocus(): void {
    for (const el of svg!.querySelectorAll(".is-focus")) el.classList.remove("is-focus");
    const els = elementsFor(focusIds);
    for (const id of focusIds) {
      const place = current.regions[id];
      if (!place) continue;
      for (const [pid, box] of Object.entries(current.pieces)) {
        if (inside(box, place)) {
          const el = pieceEls.get(pid);
          if (el) els.push(el);
        }
      }
    }
    for (const el of els) el.classList.add("is-focus");
    svg!.classList.toggle("has-focus", els.length > 0);
    pan();
  }

  const canvas = svg.parentElement;
  function pan(): void {
    if (!canvas) return;
    const roomX = canvas.scrollWidth - canvas.clientWidth;
    const roomY = canvas.scrollHeight - canvas.clientHeight;
    if (roomX <= 1 && roomY <= 1) return;
    const target: Box[] = [];
    for (const id of focusIds) {
      const box = current.pieces[id] ?? current.regions[id];
      if (box) target.push(box);
      const arrow = arrowsById.get(id);
      if (arrow) {
        const a = current.pieces[arrow.from];
        const b = current.pieces[arrow.to];
        if (a) target.push(a);
        if (b) target.push(b);
      }
    }
    if (target.length === 0) target.push(...Object.values(current.pieces));
    const x0 = Math.min(...target.map((b) => b.x));
    const y0 = Math.min(...target.map((b) => b.y));
    const x1 = Math.max(...target.map((b) => b.x + b.w));
    const y1 = Math.max(...target.map((b) => b.y + b.h));
    const scale = svg!.clientWidth / data.size.w;
    canvas.scrollTo({
      left: Math.max(0, Math.min(roomX, ((x0 + x1) / 2) * scale - canvas.clientWidth / 2)),
      top: Math.max(0, Math.min(roomY, ((y0 + y1) / 2) * scale - canvas.clientHeight / 2)),
      behavior: reduced.matches ? "auto" : "smooth",
    });
  }

  const marks = new Map<string, string>();
  function paintMarks(): void {
    const base = runtime?.marks?.(current.id) ?? {};
    for (const [pid, el] of pieceEls) {
      const mark = el.querySelector<SVGTextElement>(".bp-piece-mark");
      if (!mark) continue;
      delete mark.dataset.tone;
      const text = marks.get(pid) ?? base[pid] ?? "";
      mark.textContent = current.pieces[pid] ? text : "";
    }
  }

  let run: AbortController | null = null;
  function stopRun(): void {
    run?.abort();
    run = null;
    packets?.replaceChildren();
    for (const b of runButtons) b.classList.remove("is-running");
  }

  function sleep(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      if (signal.aborted) return reject(new AbortedRun());
      const timer = window.setTimeout(resolve, ms);
      signal.addEventListener(
        "abort",
        () => {
          window.clearTimeout(timer);
          reject(new AbortedRun());
        },
        { once: true },
      );
    });
  }

  function flash(id: string, tone: Tone): void {
    const el = pieceEls.get(id);
    if (!el) return;
    el.style.setProperty("--hit", `var(--bp-${tone})`);
    el.dataset.hit = "";
    window.setTimeout(() => delete el.dataset.hit, 260);
  }

  function travel(a: Arrow, back: boolean, tone: Tone, ms: number, signal: AbortSignal): Promise<void> {
    const line = arrowEls.get(a.id)?.querySelector<SVGPathElement>(".bp-arrow-line");
    if (!line || !packets || ms <= 0) return sleep(ms, signal);
    const length = line.getTotalLength();
    const dot = document.createElementNS(SVG, "circle");
    dot.setAttribute("r", "4");
    dot.setAttribute("class", "bp-packet");
    dot.dataset.tone = tone;
    packets.append(dot);
    const start = performance.now();
    return new Promise((resolve, reject) => {
      const frame = (now: number): void => {
        if (signal.aborted) {
          dot.remove();
          return reject(new AbortedRun());
        }
        const raw = Math.min(1, (now - start) / ms);
        const t = raw < 0.5 ? 2 * raw * raw : 1 - (-2 * raw + 2) ** 2 / 2;
        const p = line.getPointAtLength(length * (back ? 1 - t : t));
        dot.setAttribute("cx", String(p.x));
        dot.setAttribute("cy", String(p.y));
        if (raw < 1) requestAnimationFrame(frame);
        else {
          dot.remove();
          resolve();
        }
      };
      requestAnimationFrame(frame);
    });
  }

  async function play(id: string): Promise<void> {
    await ready;
    const runner = runtime?.scenarios[id];
    const meta = data.scenarios.find((s) => s.id === id);
    if (!runner || !meta) return;
    stopRun();
    if (svg!.dataset.lens === "depends" && data.arrows.some((a) => a.kind === "call")) setLens("calls");
    const controller = new AbortController();
    run = controller;
    const { signal } = controller;
    marks.clear();
    paintMarks();
    const button = runButtons.find((b) => b.dataset.run === id);
    button?.classList.add("is-running");
    const motion = reduced.matches ? 0 : 1;
    const ctx: RunContext = {
      variant: current.id,
      signal,
      async hop(arrowId: string, _label: string, options: HopOptions = {}) {
        const a = arrowsById.get(arrowId);
        if (!a || !arrowShown(a, current)) throw new Error(`Arrow ${arrowId} is not drawn in ${current.id}`);
        const tone = options.tone ?? meta.tone;
        const ms = options.ms ?? 420;
        const to = options.back ? a.from : a.to;
        await travel(a, Boolean(options.back), tone, ms * motion, signal);
        flash(to, tone);
      },
      note() {
        if (signal.aborted) throw new AbortedRun();
      },
      mark(piece: string, text: string, tone?: Tone) {
        if (signal.aborted) throw new AbortedRun();
        marks.set(piece, text);
        const el = pieceEls.get(piece)?.querySelector<SVGTextElement>(".bp-piece-mark");
        if (el) {
          el.textContent = text;
          if (tone) el.dataset.tone = tone;
          else delete el.dataset.tone;
        }
      },
      async wait(ms: number) {
        await sleep(ms * motion, signal);
      },
    };
    try {
      await runner(ctx);
    } catch (err) {
      if (!(err instanceof AbortedRun)) throw err;
    } finally {
      if (run === controller) {
        run = null;
        button?.classList.remove("is-running");
      }
    }
  }

  for (const t of tabs) t.addEventListener("click", () => setVariant(t.dataset.variant ?? ""));
  for (const p of picks) p.addEventListener("click", () => setVariant(p.dataset.pick ?? ""));
  for (const t of lensTabs) t.addEventListener("click", () => setLens((t.dataset.lensPick as Lens) ?? "calls"));
  for (const b of runButtons) b.addEventListener("click", () => void play(b.dataset.run ?? ""));

  for (const term of document.querySelectorAll<HTMLElement>(".bp-term")) {
    const ids = (term.dataset.term ?? "").split(",").map((s) => s.trim());
    const on = (): void => elementsFor(ids).forEach((el) => el.classList.add("is-hover"));
    const off = (): void => elementsFor(ids).forEach((el) => el.classList.remove("is-hover"));
    term.addEventListener("pointerenter", on);
    term.addEventListener("pointerleave", off);
    term.addEventListener("focus", on);
    term.addEventListener("blur", off);
  }

  let active = -2;
  let playTimer = 0;
  function enter(index: number): void {
    if (index === active) return;
    active = index;
    root!.classList.toggle("is-live", index >= 0);
    sections.forEach((s, i) => s.classList.toggle("is-active", i === index));
    window.clearTimeout(playTimer);
    const s = data.sections[index];
    if (!s) {
      setFocus([]);
      return;
    }
    const switching = s.variant && s.variant !== current.id;
    if (s.variant) setVariant(s.variant, false);
    if (s.lens) setLens(s.lens);
    setFocus(s.focus ?? []);
    if (s.play) {
      const id = s.play;
      playTimer = window.setTimeout(() => {
        if (active === index) void play(id);
      }, switching && !reduced.matches ? MORPH_MS + 150 : 350);
    }
  }

  let queued = false;
  function measure(): void {
    queued = false;
    const line = window.innerHeight * (window.innerWidth <= 1000 ? 0.72 : 0.45);
    let index = -1;
    sections.forEach((s, i) => {
      if (s.getBoundingClientRect().top < line) index = i;
    });
    const last = sections[sections.length - 1];
    if (last && last.getBoundingClientRect().bottom < line * 0.6) index = sections.length - 1;
    enter(index);
  }
  const queue = (): void => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(measure);
  };
  window.addEventListener("scroll", queue, { passive: true });
  window.addEventListener("resize", queue);
  measure();
}

boot();
