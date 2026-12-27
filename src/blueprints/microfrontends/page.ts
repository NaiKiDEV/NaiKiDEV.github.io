import { svg } from "../kit/sheets";
import type { Box, CellTone, DrawPart } from "../kit/types";
import { drawSeats, seatsSize } from "./seats";

const CHAR = 6.62;
const BAR = 21;
const HEAD = 23;
const GAP = 5;
const TITLE = 23;
const LINE = 15;

export type Slot = "all" | "strip" | "tall" | "under" | "under-tall" | "under-left" | "under-right" | "left" | "right" | "header";

export interface Line {
  readonly text: string;
  readonly value?: string;
  readonly tone?: CellTone;
}

export interface Area {
  readonly id: string;
  readonly at: Slot;
  readonly name: string;
  readonly version?: string;
  readonly tone?: CellTone;
  readonly state: "empty" | "shown" | "fallback";
  readonly address?: string;
  readonly seats?: readonly string[];
  readonly lines?: readonly Line[];
  readonly fields?: readonly string[];
  readonly action?: string;
}

export interface Page {
  readonly bare?: boolean;
  readonly host: string;
  readonly path: string;
  readonly hit?: readonly [number, number];
  readonly shell: string | null;
  readonly shellVersion?: string;
  readonly shellTone?: CellTone;
  readonly areas: readonly Area[];
}

interface Held {
  readonly el: SVGGElement;
  state: string;
  area: Area | null;
}

interface Drawn {
  readonly bar: SVGGElement;
  readonly head: SVGGElement;
  readonly body: SVGGElement;
  readonly areas: Map<string, Held>;
  barState: string;
  headState: string;
}

const drawn = new WeakMap<SVGGElement, Drawn>();

export function pagePart(page: Page, h: number, id = "page"): DrawPart {
  return { kind: "draw", id, h, state: page, draw: (host, w, height, before) => draw(host, page, w, height, before !== undefined) };
}

function slotBox(at: Slot, w: number, h: number, bare: boolean): Box {
  const start = bare ? 0 : BAR + GAP;
  const top = start + HEAD + GAP;
  const room = h - top;
  const strip = 24;
  const below = top + strip + GAP;
  const left = Math.round(w * 0.58);
  if (at === "header") return { x: w - 132, y: start + 3, w: 129, h: HEAD - 6 };
  if (at === "strip") return { x: 0, y: top, w, h: strip };
  if (at === "under") return { x: 0, y: below, w, h: h - below };
  if (at === "tall") return { x: 0, y: top, w, h: 40 };
  if (at === "under-tall") return { x: 0, y: top + 40 + GAP, w, h: room - 40 - GAP };
  if (at === "under-left") return { x: 0, y: below, w: left, h: h - below };
  if (at === "under-right") return { x: left + GAP, y: below, w: w - left - GAP, h: h - below };
  if (at === "left") return { x: 0, y: top, w: (w - GAP) / 2, h: room };
  if (at === "right") return { x: (w + GAP) / 2, y: top, w: (w - GAP) / 2, h: room };
  return { x: 0, y: top, w, h: room };
}

function frame(x: number, y: number, w: number, h: number, dashed = false): SVGRectElement {
  const el = svg("rect", { x: x + 0.5, y: y + 0.5, width: Math.max(0, w - 1), height: Math.max(0, h - 1), rx: 2 });
  el.style.fill = "none";
  el.style.stroke = "var(--page-edge, rgb(236 232 223 / 0.26))";
  if (dashed) el.setAttribute("stroke-dasharray", "3 3");
  return el;
}

function label(x: number, y: number, text: string, end = false): SVGTextElement {
  const el = svg("text", { x, y, "text-anchor": end ? "end" : "start" }, text);
  el.style.font = "500 11.5px var(--sans)";
  el.style.fill = "var(--text)";
  return el;
}

function mono(x: number, y: number, text: string, tone?: CellTone, end = false): SVGTextElement {
  const el = svg("text", { x, y, "text-anchor": end ? "end" : "start" }, text);
  if (tone) el.dataset.tone = tone;
  return el;
}

function wash(el: SVGGElement, box: Box, tone: CellTone | undefined): void {
  const rect = svg("rect", { class: "bp-wash", x: box.x, y: box.y, width: box.w, height: box.h });
  if (tone) rect.dataset.tone = tone;
  el.prepend(rect);
  rect.animate([{ opacity: 0.3 }, { opacity: 0.3, offset: 0.2 }, { opacity: 0 }], { duration: 1200, easing: "ease-out" }).onfinish = () => rect.remove();
}

function appear(el: SVGGElement, dy: number): void {
  el.animate([{ opacity: 0, transform: `translateY(${dy}px)` }, { opacity: 1, transform: "none" }], { duration: 340, easing: "cubic-bezier(0.16, 1, 0.3, 1)" });
}

function leave(el: SVGGElement): void {
  const out = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: "ease-out" });
  out.onfinish = () => el.remove();
  out.oncancel = () => el.remove();
}

function drawBar(el: SVGGElement, page: Page, w: number, animate: boolean): void {
  const from = 8 + page.host.length * CHAR;
  el.replaceChildren(frame(0, 0, w, BAR));
  if (page.hit) {
    const x = from + page.hit[0] * CHAR;
    const width = (page.hit[1] - page.hit[0]) * CHAR;
    const under = svg("rect", { x: x - 1, y: 4, width: width + 2, height: BAR - 8 });
    under.dataset.tone = "read";
    under.style.fill = "color-mix(in srgb, var(--tone) 26%, transparent)";
    const line = svg("path", { d: `M${x - 1} ${BAR - 3.5}h${width + 2}` });
    line.dataset.tone = "read";
    line.style.stroke = "var(--tone)";
    line.style.strokeWidth = "1.5";
    el.append(under, line);
  }
  el.append(mono(8, 14.5, page.host, "muted"), mono(from, 14.5, page.path, "strong"));
  if (animate) wash(el, { x: 0, y: 0, w, h: BAR }, "read");
}

function drawHead(el: SVGGElement, page: Page, w: number, animate: boolean): void {
  if (page.shell === null) {
    el.replaceChildren();
    return;
  }
  const y = page.bare ? 0 : BAR + GAP;
  const name = label(8, y + 15.5, page.shell);
  el.replaceChildren(frame(0, y, w, HEAD), name);
  if (page.shellVersion) el.append(mono(8 + page.shell.length * 6.3 + 12, y + 15.5, page.shellVersion, page.shellTone ?? "muted"));
  if (animate) appear(el, -4);
}

function drawFallback(el: SVGGElement, area: Area, b: Box): void {
  const top = b.y + (b.h > TITLE * 2 ? TITLE : 1);
  const cross = svg("path", { d: `M${b.x + 1} ${top}L${b.x + b.w - 1} ${b.y + b.h - 1}M${b.x + b.w - 1} ${top}L${b.x + 1} ${b.y + b.h - 1}` });
  cross.style.stroke = "var(--tone)";
  cross.style.opacity = "0.45";
  el.append(cross);
  const text = area.lines?.[0]?.text ?? "";
  if (!text || area.at === "header") return;
  const width = text.length * CHAR + 14;
  const y = b.y + (b.h + 14) / 2;
  const plate = svg("rect", { x: b.x + b.w / 2 - width / 2, y: y - 10, width, height: 20 });
  plate.style.fill = "#15181a";
  const words = mono(b.x + b.w / 2, y + 4, text, "fail");
  words.setAttribute("text-anchor", "middle");
  el.append(plate, words);
}

function drawForm(el: SVGGElement, area: Area, b: Box, bottom: number): void {
  const fields = area.fields ?? [];
  const names = Math.max(...fields.map((f) => f.length)) * CHAR + 10;
  fields.forEach((field, i) => {
    const y = b.y + i * 20;
    if (y + 17 > bottom) return;
    const input = frame(b.x + names, y, b.w - names, 17);
    input.style.stroke = "rgb(236 232 223 / 0.26)";
    el.append(mono(b.x, y + 12, field, "muted"), input);
  });
  const y = b.y + fields.length * 20;
  if (!area.action || y + 18 > bottom + 2) return;
  const w = area.action.length * 6.6 + 26;
  const button = frame(b.x + names, y, w, 18);
  button.style.stroke = "rgb(236 232 223 / 0.7)";
  const text = label(b.x + names + w / 2, y + 13, area.action);
  text.setAttribute("text-anchor", "middle");
  el.append(button, text);
}

function drawArea(el: SVGGElement, area: Area, b: Box, before: readonly string[] | undefined): void {
  const empty = area.state === "empty";
  el.replaceChildren();
  if (area.state === "fallback") {
    el.dataset.tone = "fail";
    el.style.setProperty("--page-edge", "var(--tone)");
  } else {
    delete el.dataset.tone;
    el.style.setProperty("--page-edge", empty ? "rgb(236 232 223 / 0.26)" : "rgb(236 232 223 / 0.5)");
  }
  el.append(frame(b.x, b.y, b.w, b.h, empty));
  const inline = area.at === "header";
  const base = b.y + (inline ? 12.5 : 15.5);
  const name = label(b.x + 7, base, area.name);
  if (empty) name.style.fill = "var(--muted)";
  el.append(name);
  if (inline) {
    const text = area.lines?.[0];
    el.append(mono(b.x + b.w - 7, base, text ? text.text : (area.version ?? ""), text ? text.tone : (area.tone ?? "muted"), true));
    return;
  }
  if (area.address) {
    const inner = frame(b.x + 3, b.y + 3, b.w - 6, b.h - 6);
    inner.style.opacity = "0.6";
    el.append(inner, mono(b.x + b.w - 9, base + 1, area.address, area.tone ?? "muted", true));
    name.setAttribute("x", String(b.x + 9));
    name.setAttribute("y", String(base + 1));
  } else if (area.version) el.append(mono(b.x + b.w - 7, base, area.version, area.tone ?? "muted", true));
  if (area.at === "strip" && area.state === "shown") {
    const text = (area.lines ?? []).map((l) => l.text).join(", ");
    el.append(mono(b.x + 7 + area.name.length * 6.4 + 12, base, text));
    return;
  }
  if (area.state === "fallback") {
    drawFallback(el, area, b);
    return;
  }
  let top = b.y + TITLE;
  let x = b.x + (area.address ? 9 : 7);
  if (area.seats) {
    const size = seatsSize(area.seats, b.w - 14, b.y + b.h - top - 5);
    drawSeats(el, area.seats, x, top + 1, size.pitch, before);
    if (b.w - size.w > 90) x += size.w + 14;
    else top += size.h + 5;
  }
  for (const [i, line] of (area.lines ?? []).entries()) {
    const y = top + 10 + i * LINE;
    if (y > b.y + b.h - 2) break;
    el.append(mono(x, y, line.text, line.value === undefined ? line.tone : undefined));
    if (line.value !== undefined) el.append(mono(b.x + b.w - 7, y, line.value, line.tone, true));
  }
  if (area.fields) drawForm(el, area, { x, y: top + (area.lines?.length ?? 0) * LINE + 3, w: b.x + b.w - 7 - x, h: 0 }, b.y + b.h - 6);
}

function draw(host: SVGGElement, page: Page, w: number, h: number, animate: boolean): void {
  let d = drawn.get(host);
  if (!d) {
    d = { bar: svg("g"), head: svg("g"), body: svg("g"), areas: new Map(), barState: "", headState: "" };
    host.replaceChildren(d.bar, d.head, d.body);
    drawn.set(host, d);
  }
  const barState = JSON.stringify([page.host, page.path, page.hit, w]);
  if (barState !== d.barState && !page.bare) drawBar(d.bar, page, w, animate);
  d.barState = barState;
  const headState = JSON.stringify([page.shell, page.shellVersion, page.shellTone, w]);
  if (headState !== d.headState) drawHead(d.head, page, w, animate);
  d.headState = headState;

  const keep = new Set<string>();
  for (const area of page.areas) {
    const key = `${area.id}/${area.at}`;
    keep.add(key);
    const box = slotBox(area.at, w, h, Boolean(page.bare));
    const state = JSON.stringify([area, box]);
    let held = d.areas.get(key);
    if (held?.state === state) continue;
    const fresh = !held;
    if (!held) {
      held = { el: svg("g"), state: "", area: null };
      d.areas.set(key, held);
      d.body.append(held.el);
    }
    const before = held.area;
    drawArea(held.el, area, box, animate ? before?.seats : undefined);
    held.state = state;
    held.area = area;
    if (!animate) continue;
    if (fresh) appear(held.el, 5);
    if (area.state === "empty") continue;
    if (area.state !== before?.state || area.version !== before.version) wash(held.el, box, area.state === "fallback" ? "fail" : area.tone && area.tone !== "muted" ? area.tone : "ok");
    else if (area.at === "header") wash(held.el, box, area.lines?.[0]?.tone);
  }
  for (const [key, held] of d.areas) {
    if (keep.has(key)) continue;
    d.areas.delete(key);
    if (animate) leave(held.el);
    else held.el.remove();
  }
}
