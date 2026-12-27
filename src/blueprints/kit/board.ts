import { arrowLabelAt, arrowShown, geometryOf, hiddenBox, isSheet, lerpBox, lerpRegion, markAt, pieceText, piecePaths, regionLabel, regionPath, sheetBox } from "./geometry.ts";
import type { Frame, Hop, Mark } from "./record.ts";
import { Sheet, svg } from "./sheets.ts";
import type { Arrow, Box, Piece, Region, RegionPlace, Tone, Variant, View } from "./types.ts";

export interface BoardData {
  readonly size: { w: number; h: number };
  readonly pieces: readonly Piece[];
  readonly regions: readonly Region[];
  readonly arrows: readonly Arrow[];
  readonly variants: readonly Variant[];
}

export const MORPH_MS = 700;
const TRAIL = 0.24;
const CHAR = 6.62;

interface Packet {
  readonly el: SVGGElement;
  readonly line: SVGPathElement;
  readonly trail: SVGPathElement;
  readonly dot: SVGCircleElement;
  readonly slip: SVGGElement | null;
  readonly slipW: number;
  readonly length: number;
}

const ease = (raw: number): number => (raw < 0.5 ? 2 * raw * raw : 1 - (-2 * raw + 2) ** 2 / 2);

export class Board {
  readonly root: SVGSVGElement;
  readonly data: BoardData;
  current: Variant;
  private readonly still: () => boolean;
  private readonly pieces = new Map<string, Piece>();
  private readonly arrows = new Map<string, Arrow>();
  private readonly pieceEls = new Map<string, SVGGElement>();
  private readonly regionEls = new Map<string, SVGGElement>();
  private readonly arrowEls = new Map<string, SVGGElement>();
  private readonly boxes = new Map<string, Box>();
  private readonly places = new Map<string, RegionPlace>();
  private readonly sheets = new Map<string, Sheet>();
  private readonly packets = new Map<number, Packet>();
  private readonly layer: SVGGElement;
  private view: View = {};
  private morph = 0;
  private focusIds: readonly string[] = [];

  constructor(root: SVGSVGElement, data: BoardData, still: () => boolean) {
    this.root = root;
    this.data = data;
    this.still = still;
    const first = data.variants[0];
    if (!first) throw new Error("A blueprint needs a variant");
    this.current = first;
    for (const p of data.pieces) {
      this.pieces.set(p.id, p);
      this.boxes.set(p.id, first.pieces[p.id] ?? hiddenBox(p.id, data.variants, "pieces"));
    }
    for (const r of data.regions) this.places.set(r.id, first.regions[r.id] ?? (hiddenBox(r.id, data.variants, "regions") as RegionPlace));
    for (const a of data.arrows) this.arrows.set(a.id, a);
    root.querySelectorAll<SVGGElement>("[data-piece]").forEach((el) => this.pieceEls.set(el.dataset.piece ?? "", el));
    root.querySelectorAll<SVGGElement>("[data-region]").forEach((el) => this.regionEls.set(el.dataset.region ?? "", el));
    root.querySelectorAll<SVGGElement>("[data-arrow]").forEach((el) => this.arrowEls.set(el.dataset.arrow ?? "", el));
    this.layer = root.querySelector<SVGGElement>("[data-packets]") ?? root.appendChild(svg("g"));
    for (const [id, piece] of this.pieces) {
      const host = piece.sheet ? this.pieceEls.get(id)?.querySelector<SVGGElement>(".bp-sheet") : null;
      if (host) this.sheets.set(id, new Sheet(host, id));
    }
    this.draw();
  }

  arrow(id: string): Arrow | null {
    const a = this.arrows.get(id);
    return a && arrowShown(a, this.current) ? a : null;
  }

  name(id: string): string {
    return this.current.labels?.[id] ?? this.pieces.get(id)?.label ?? id;
  }

  setVariant(id: string, done: () => void): boolean {
    const next = this.data.variants.find((v) => v.id === id);
    if (!next || next === this.current) return false;
    const prev = this.current;
    this.current = next;
    const fromBoxes = new Map(this.boxes);
    const fromPlaces = new Map(this.places);
    const toBoxes = new Map<string, Box>();
    const toPlaces = new Map<string, RegionPlace>();
    for (const [pid, box] of this.boxes) {
      const target = next.pieces[pid];
      if (target && !prev.pieces[pid]) fromBoxes.set(pid, target);
      toBoxes.set(pid, target ?? box);
    }
    for (const [rid, place] of this.places) {
      const target = next.regions[rid];
      if (target && !prev.regions[rid]) fromPlaces.set(rid, target);
      toPlaces.set(rid, target ?? place);
    }
    for (const [pid, el] of this.pieceEls) {
      const piece = this.pieces.get(pid);
      el.classList.toggle("is-off", !next.pieces[pid]);
      const label = el.querySelector(".bp-piece-label");
      if (piece && label) label.textContent = next.labels?.[pid] ?? piece.label;
      const sub = el.querySelector(".bp-piece-sub");
      if (piece?.sub && sub) sub.textContent = next.subs?.[pid] ?? piece.sub;
    }
    for (const r of this.data.regions) {
      const el = this.regionEls.get(r.id);
      const label = el?.querySelector(".bp-region-label");
      if (label) label.textContent = next.labels?.[r.id] ?? r.label;
      el?.classList.toggle("is-off", !next.regions[r.id]);
      el?.classList.toggle("is-quiet", Boolean(next.regions[r.id]?.quiet));
    }
    for (const a of this.data.arrows) {
      const el = this.arrowEls.get(a.id);
      el?.classList.toggle("is-off", !arrowShown(a, next));
      const label = el?.querySelector(".bp-arrow-label");
      if (label) label.textContent = next.arrowLabels?.[a.id] ?? a.label ?? "";
    }
    this.paintFocus();

    const token = ++this.morph;
    const duration = this.still() ? 0 : MORPH_MS;
    const start = performance.now();
    const step = (now: number): void => {
      if (token !== this.morph) return;
      const raw = duration === 0 ? 1 : Math.min(1, Math.max(0, now - start) / duration);
      const t = raw < 0.5 ? 4 * raw * raw * raw : 1 - (-2 * raw + 2) ** 3 / 2;
      for (const [pid, to] of toBoxes) this.boxes.set(pid, lerpBox(fromBoxes.get(pid) ?? to, to, t));
      for (const [rid, to] of toPlaces) this.places.set(rid, lerpRegion(fromPlaces.get(rid) ?? to, to, t));
      this.draw();
      if (raw < 1) requestAnimationFrame(step);
      else done();
    };
    requestAnimationFrame(step);
    return true;
  }

  draw(): void {
    for (const id of this.boxes.keys()) this.drawPiece(id);
    for (const id of this.places.keys()) this.drawRegion(id);
    for (const a of this.data.arrows) this.drawArrow(a);
  }

  private drawPiece(id: string): void {
    const el = this.pieceEls.get(id);
    const box = this.boxes.get(id);
    const piece = this.pieces.get(id);
    if (!el || !box || !piece) return;
    const shape = piece.shape ?? "box";
    const paths = piecePaths(shape, box);
    el.querySelector(".bp-piece-body")?.setAttribute("d", paths.body);
    if (paths.cap) el.querySelector(".bp-piece-cap")?.setAttribute("d", paths.cap);
    const open = isSheet(piece, box);
    el.classList.toggle("has-sheet", open);
    const text = pieceText(box, Boolean(piece.sub), shape, open);
    const place = (query: string, at: { x: number; y: number }): void => {
      const node = el.querySelector(query);
      node?.setAttribute("x", String(at.x));
      node?.setAttribute("y", String(at.y));
    };
    place(".bp-piece-label", text.label);
    place(".bp-piece-sub", text.sub);
    const at = markAt(box, shape, open);
    place(".bp-piece-mark", at);
    el.querySelector(".bp-piece-mark")?.setAttribute("text-anchor", at.anchor);
    const sheet = this.sheets.get(id);
    if (!sheet) return;
    const inner = sheetBox(shape, box, Boolean(piece.sub));
    sheet.el.setAttribute("transform", `translate(${inner.x} ${inner.y})`);
    sheet.resize(inner.w, inner.h);
    const rule = el.querySelector(".bp-sheet-rule");
    rule?.setAttribute("x1", String(box.x));
    rule?.setAttribute("x2", String(box.x + box.w));
    rule?.setAttribute("y1", String(inner.y - 7));
    rule?.setAttribute("y2", String(inner.y - 7));
  }

  private drawRegion(id: string): void {
    const el = this.regionEls.get(id);
    const place = this.places.get(id);
    if (!el || !place) return;
    el.querySelector(".bp-region-shape")?.setAttribute("d", regionPath(place));
    const at = regionLabel(place);
    const label = el.querySelector(".bp-region-label");
    label?.setAttribute("x", String(at.x));
    label?.setAttribute("y", String(at.y));
    label?.setAttribute("text-anchor", at.anchor);
  }

  private drawArrow(a: Arrow): void {
    const el = this.arrowEls.get(a.id);
    const from = this.boxes.get(a.from);
    const to = this.boxes.get(a.to);
    if (!el || !from || !to) return;
    const g = geometryOf(a, this.current, from, to);
    el.querySelector(".bp-arrow-line")?.setAttribute("d", g.d);
    const label = el.querySelector(".bp-arrow-label");
    if (!label) return;
    const at = arrowLabelAt(g);
    label.setAttribute("x", String(at.x));
    label.setAttribute("y", String(at.y));
    label.setAttribute("text-anchor", at.anchor);
  }

  show(frame: Frame, animate: boolean): void {
    this.showMarks(frame.marks);
    this.showView(frame.view, animate && !this.still());
  }

  showMarks(marks: ReadonlyMap<string, Mark>): void {
    for (const [pid, el] of this.pieceEls) {
      const node = el.querySelector<SVGTextElement>(".bp-piece-mark");
      if (!node) continue;
      const mark = this.current.pieces[pid] ? marks.get(pid) : undefined;
      node.textContent = mark?.text ?? "";
      if (mark?.tone) node.dataset.tone = mark.tone;
      else delete node.dataset.tone;
    }
  }

  showView(view: View, animate: boolean): void {
    this.view = view;
    for (const [id, sheet] of this.sheets) {
      const box = this.current.pieces[id];
      const piece = this.pieces.get(id);
      const parts = view[id];
      if (!box || !piece || !parts || !isSheet(piece, box)) {
        if (box) sheet.clear();
        continue;
      }
      const inner = sheetBox(piece.shape ?? "box", box, Boolean(piece.sub));
      sheet.show(parts, inner.w, inner.h, animate);
    }
  }

  travel(hop: Hop, index: number, progress: number): void {
    const packet = this.packets.get(index) ?? this.launch(hop, index);
    if (!packet) return;
    const p = ease(progress);
    const at = hop.back ? 1 - p : p;
    packet.trail.setAttribute("stroke-dashoffset", String(hop.back ? -at : TRAIL - at));
    const point = packet.line.getPointAtLength(packet.length * at);
    packet.dot.setAttribute("cx", String(point.x));
    packet.dot.setAttribute("cy", String(point.y));
    if (packet.slip) {
      const x = Math.max(2, Math.min(this.data.size.w - packet.slipW - 2, point.x - packet.slipW / 2));
      const y = Math.max(2, point.y - 27);
      packet.slip.setAttribute("transform", `translate(${Math.round(x * 10) / 10} ${Math.round(y * 10) / 10})`);
    }
  }

  private launch(hop: Hop, index: number): Packet | null {
    const line = this.arrowEls.get(hop.arrow)?.querySelector<SVGPathElement>(".bp-arrow-line");
    if (!line) return null;
    const el = svg("g", { class: "bp-packet" });
    el.dataset.tone = hop.tone;
    const trail = svg("path", { class: "bp-packet-trail", d: line.getAttribute("d") ?? "", pathLength: 1, "stroke-dasharray": `${TRAIL} 2` });
    const dot = svg("circle", { class: "bp-packet-dot", r: hop.call ? 4 : 4.5 });
    el.append(trail, dot);
    let slip: SVGGElement | null = null;
    const slipW = hop.carry.length * CHAR + 14;
    if (hop.carry) {
      slip = svg("g", { class: "bp-slip" });
      slip.append(svg("rect", { x: 0, y: 0, width: slipW, height: 18, rx: 2 }), svg("text", { x: 7, y: 13 }, hop.carry));
      el.append(slip);
    }
    this.layer.append(el);
    const packet = { el, line, trail, dot, slip, slipW, length: line.getTotalLength() };
    this.packets.set(index, packet);
    this.lit(hop, true);
    return packet;
  }

  land(index: number, hop: Hop | undefined): void {
    const packet = this.packets.get(index);
    if (!packet) return;
    packet.el.remove();
    this.packets.delete(index);
    if (hop) this.lit(hop, false);
  }

  private lit(hop: Hop, on: boolean): void {
    for (const el of [this.arrowEls.get(hop.arrow), this.pieceEls.get(hop.from), this.pieceEls.get(hop.to)]) {
      if (!el) continue;
      const count = Math.max(0, Number(el.dataset.lit ?? 0) + (on ? 1 : -1));
      if (count > 0) el.dataset.lit = String(count);
      else delete el.dataset.lit;
    }
  }

  flash(id: string, tone: Tone): void {
    const el = this.pieceEls.get(id);
    if (!el) return;
    const ring = el.querySelector<SVGPathElement>(".bp-piece-ring");
    const body = el.querySelector(".bp-piece-body");
    if (!ring || !body) return;
    ring.setAttribute("d", body.getAttribute("d") ?? "");
    ring.dataset.tone = tone;
    ring.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 520, easing: "ease-out" });
  }

  elements(ids: readonly string[]): SVGGElement[] {
    return ids.flatMap((id) => {
      const el = this.pieceEls.get(id) ?? this.regionEls.get(id) ?? this.arrowEls.get(id);
      return el ? [el] : [];
    });
  }

  setFocus(ids: readonly string[]): void {
    this.focusIds = ids;
    this.paintFocus();
  }

  private paintFocus(): void {
    for (const el of this.root.querySelectorAll(".is-focus")) el.classList.remove("is-focus");
    const els = this.elements(this.focusIds);
    for (const id of this.focusIds) {
      const place = this.current.regions[id];
      if (!place) continue;
      for (const [pid, box] of Object.entries(this.current.pieces)) {
        const cx = box.x + box.w / 2;
        const cy = box.y + box.h / 2;
        const inside = cx > place.x && cx < place.x + place.w && cy > place.y && cy < place.y + place.h;
        const el = this.pieceEls.get(pid);
        if (inside && el) els.push(el);
      }
    }
    for (const el of els) el.classList.add("is-focus");
    this.root.classList.toggle("has-focus", els.length > 0);
  }

  leadBox(): Box {
    const first = this.focusIds.find((id) => this.current.pieces[id] ?? this.current.regions[id]);
    return this.focusBox(first ? [first] : this.focusIds);
  }

  focusBox(ids: readonly string[] = this.focusIds): Box {
    const target: Box[] = [];
    for (const id of ids) {
      const box = this.current.pieces[id] ?? this.current.regions[id];
      if (box) target.push(box);
      const arrow = this.arrows.get(id);
      for (const end of arrow ? [arrow.from, arrow.to] : []) {
        const piece = this.current.pieces[end];
        if (piece) target.push(piece);
      }
    }
    if (target.length === 0) target.push(...Object.values(this.current.pieces));
    const x = Math.min(...target.map((b) => b.x));
    const y = Math.min(...target.map((b) => b.y));
    return { x, y, w: Math.max(...target.map((b) => b.x + b.w)) - x, h: Math.max(...target.map((b) => b.y + b.h)) - y };
  }

  refresh(): void {
    this.showView(this.view, false);
  }
}

