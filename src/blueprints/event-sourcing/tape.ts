import type { DrawPart } from "../kit/types";
import { CHAR, EASE_BOTH, EASE_OUT, INK, Pen } from "../kit/pen";
import { SEAT, isOld, toRaw, type Raw } from "./model";
import { SEED } from "./seed";
import { WORDS, plural, type World } from "./world";

type Kind = "hold" | "expired" | "sale" | "old sale" | "refund";

const kindOf = (raw: Raw, migrated: boolean): Kind => (isOld(raw) && !migrated ? "old sale" : (WORDS[raw.type] as Kind));
const STREAM = SEED.events.filter((e) => e.stream === SEAT).map((e) => e.raw);

const short = (n: number): number => Math.round(n * 100) / 100;

function glyph(kind: Kind, x: number, y: number, w: number, h: number): string {
  const bar = (top: number, height: number): string => `M${short(x)} ${short(y + top)}h${short(w)}v${short(height)}h${short(-w)}z`;
  if (kind === "hold") return bar(h * 0.55, h * 0.45);
  if (kind === "expired") return bar(h - 1.6, 1.6);
  if (kind === "old sale") return bar(0, h * 0.4) + bar(h * 0.6, h * 0.4);
  if (kind === "refund") return `M${short(x + 0.4)} ${short(y + 0.4)}h${short(w - 0.8)}v${short(h - 0.8)}h${short(0.8 - w)}zM${short(x)} ${short(y + h)}L${short(x + w)} ${short(y)}`;
  return bar(0, h);
}

interface State {
  readonly added: readonly Kind[];
  readonly from: number;
  readonly at: number;
  readonly carets: readonly number[];
  readonly snapshot: number;
  readonly migrated: boolean;
}

const HEAD = 16;
const LEGEND: readonly Kind[] = ["hold", "expired", "sale", "refund"];

interface Marks {
  readonly solid: readonly string[];
  readonly outline: readonly string[];
}

const known = new Map<string, Marks>();

function marksOf(key: string, migrated: boolean, mark: (kind: Kind, i: number) => string): Marks {
  let marks = known.get(key);
  if (!marks) {
    const kinds = STREAM.map((raw) => kindOf(raw, migrated));
    marks = { solid: kinds.map((k, i) => (k === "refund" ? "" : mark(k, i))), outline: kinds.map((k, i) => (k === "refund" ? mark(k, i) : "")) };
    known.set(key, marks);
  }
  return marks;
}

function draw(host: SVGGElement, w: number, h: number, s: State, lines: number, before: State | undefined): void {
  const pen = Pen.on(host, !before);
  const count = STREAM.length + s.added.length;
  const per = Math.ceil((STREAM.length + 8) / lines);
  const pitch = w / per;
  const lh = (h - HEAD) / lines;
  const at = (i: number): { x: number; y: number } => ({ x: (i % per) * pitch, y: HEAD + Math.floor(i / per) * lh });
  pen.title("title", 0, 10, s.migrated ? `B7, ${plural(count, "row")}` : w < 400 ? "B7" : `Stream B7, ${plural(count, "event")}`);
  const legend: readonly Kind[] = s.migrated ? LEGEND : [...LEGEND, "old sale"];
  let right = w;
  for (const kind of [...legend].reverse()) {
    right -= kind.length * CHAR;
    pen.text(`l-${kind}`, right, 10, kind, "muted");
    right -= 8;
    pen.put(`g-${kind}`, "path", { d: glyph(kind, right, 1, 3.4, 9), style: kind === "refund" ? `fill:none;stroke:${INK.muted}` : `fill:${INK.muted}` });
    right -= 11;
  }
  const mark = (kind: Kind, i: number): string => glyph(kind, at(i).x, at(i).y, pitch - 1.1, lh - 3);
  const marks = marksOf(`${w} ${h} ${lines} ${s.migrated}`, s.migrated, mark);
  const range = (name: string, from: number, to: number, ink: string): void => {
    pen.put(name, "path", { d: marks.solid.slice(from, to).join(""), style: `fill:${ink}` });
    pen.put(`${name}-outline`, "path", { d: marks.outline.slice(from, to).join(""), style: `fill:none;stroke:${ink};stroke-width:0.9` });
  };
  range("skipped", 0, s.from, "rgb(236 232 223 / 0.24)");
  range("read", s.from, s.at, INK.read);
  range("rest", Math.max(s.from, s.at), STREAM.length, "rgb(236 232 223 / 0.55)");
  s.added.forEach((kind, i) => {
    const el = pen.put(`added${i}`, "path", { d: mark(kind, STREAM.length + i), style: kind === "refund" ? `fill:none;stroke:${INK.write};stroke-width:0.9` : `fill:${INK.write}` });
    if (before && i >= before.added.length) pen.move(el, [{ transform: "translateY(-14px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 480, easing: EASE_OUT });
  });
  const place = (key: string, i: number, style: string): void => {
    const p = at(Math.max(0, i - 1));
    pen.put(key, "path", { d: `M${p.x + pitch - 0.5} ${p.y - 3}v${lh + 2.5}`, style });
  };
  if (s.snapshot > 0) place("snapshot", s.snapshot, `stroke:${INK.event};stroke-width:1.6`);
  s.carets.forEach((i, n) => place(`caret${n}`, i, `stroke:${INK.text};stroke-width:1.4`));
  pen.finish();
}

export function tape(w: World, h: number, lines: number): DrawPart {
  const { shown, scan } = w;
  const state: State = {
    added: w.log.read(SEAT, STREAM.length).map((s) => kindOf(s.raw, false)),
    from: scan ? 0 : (shown?.from ?? 0),
    at: scan ? scan.at : (shown?.at ?? 0),
    carets: [...w.folds.filter((f) => f.left > 0).map((f) => f.at), ...(scan && scan.at < w.log.version(SEAT) ? [scan.at] : [])],
    snapshot: w.snap?.version ?? 0,
    migrated: w.variant === "audit",
  };
  return { kind: "draw", id: "tape", h, state, draw: (host, width, height, before) => draw(host, width, height, state, lines, before as State | undefined) };
}

const GAP = 4;
const SLOTS = [128, 118] as const;

interface Card {
  readonly key: string;
  readonly text: string;
  readonly kind: Kind | null;
  readonly look: "stored" | "read" | "new" | "sent" | "refused" | "next" | "none";
}

const CARDS: Readonly<Record<Card["look"], { stroke: string; dash: string; tone: string }>> = {
  stored: { stroke: INK.line, dash: "none", tone: "" },
  read: { stroke: INK.read, dash: "none", tone: "read" },
  new: { stroke: INK.write, dash: "none", tone: "write" },
  sent: { stroke: INK.write, dash: "3 2", tone: "write" },
  refused: { stroke: INK.fail, dash: "3 2", tone: "fail" },
  next: { stroke: INK.line, dash: "2 3", tone: "muted" },
  none: { stroke: "none", dash: "none", tone: "" },
};

function drawCards(host: SVGGElement, w: number, h: number, cards: readonly Card[], before: readonly Card[] | undefined): void {
  const pen = Pen.on(host, !before);
  const stored = cards.length - 2;
  const slots = w - SLOTS[0] - SLOTS[1] - GAP;
  const wide = slots / stored - GAP;
  const left = (i: number): number => (i < stored ? i * (wide + GAP) : i === stored ? slots : w - SLOTS[1]);
  cards.forEach((card, i) => {
    const x = left(i);
    const width = i < stored ? wide : SLOTS[i - stored]!;
    const old = before?.findIndex((c) => c.key === card.key) ?? -1;
    const look = CARDS[card.look];
    const g = pen.put(card.key, "g", { transform: `translate(${x} 0)` });
    const inner = Pen.on(g);
    inner.put("box", "rect", { x: 0.5, y: 0.5, width: width - 1, height: h - 1, rx: 1, style: `fill:${card.look === "refused" ? "none" : "rgb(236 232 223 / 0.03)"};stroke:${look.stroke};stroke-dasharray:${look.dash}` });
    if (card.kind) inner.put("glyph", "path", { d: glyph(card.kind, 6, 5, 4, h - 10), "data-tone": look.tone || "muted", style: card.kind === "refund" ? "fill:none;stroke:var(--tone, var(--muted))" : "fill:var(--tone, var(--muted))" });
    inner.text("text", card.kind ? 15 : 7, h / 2 + 4, card.text, look.tone);
    inner.finish();
    if (!before) return;
    if (old < 0) pen.move(g, [{ opacity: 0, transform: `translate(${x + 14}px, 0px)` }, { opacity: 1, transform: `translate(${x}px, 0px)` }], { duration: 360, delay: card.look === "next" ? 320 : 0, easing: EASE_OUT, fill: "backwards" });
    else if (old !== i) pen.move(g, [{ transform: `translate(${left(old)}px, 0px)` }, { transform: `translate(${x}px, 0px)` }], { duration: 420, easing: EASE_BOTH });
  });
  pen.finish();
}

export function tail(w: World, stored: number): DrawPart {
  const end = w.log.version(SEAT);
  const read = w.scan ? w.scan.at : Math.max(0, ...w.folds.map((f) => f.at));
  const cards: Card[] = w.log.read(SEAT, end - stored).map((s) => ({
    key: `v${s.version}`,
    text: `${s.version} ${WORDS[s.raw.type]} ${s.raw.date}`,
    kind: kindOf(s.raw, false),
    look: s.version > STREAM.length ? "new" : s.version <= read ? "read" : "stored",
  }));
  w.attempts.forEach((a, slot) => {
    if (!a) cards.push({ key: `slot${slot}`, text: slot === 0 ? `${end + 1} next` : "", kind: null, look: slot === 0 ? "next" : "none" });
    else if (a.refused) cards.push({ key: `slot${slot}`, text: `${a.version} is taken`, kind: null, look: "refused" });
    else cards.push({ key: `v${a.version}${slot ? "b" : ""}`, text: `${a.version} ${WORDS[a.event.type]} ${a.event.date}`, kind: kindOf(toRaw(a.event), false), look: "sent" });
  });
  return { kind: "draw", id: "tail", h: 20, state: cards, draw: (host, width, height, before) => drawCards(host, width, height, cards, before as readonly Card[] | undefined) };
}
