import type { CellTone, DrawPart } from "../kit/types";
import { Pen, lines, type Line } from "../kit/lines";
import type { Desk, Listed } from "./desk";
import { LIMIT, MEMBER_PERCENT, type Discount } from "./model";

const AMOUNT = 178;
const NOTE = 200;

interface Bar {
  readonly base: number;
  readonly member: number;
  readonly code: number;
  readonly given: number;
  readonly pay: string;
  readonly off: string;
}

const line = (key: string, label: string, amount: string, note = "", tone?: CellTone): Line => ({
  key,
  cells: [label, amount, note],
  tones: [amount || note ? undefined : "muted", tone ?? "strong", "muted"],
});

export function discountLines(desk: Desk, kind: "standard" | "premiere"): Line[] {
  const used = desk.price && desk.show.discounts === kind ? desk.price.discount : null;
  const cap = kind === "standard" ? 20 : 10;
  const code = desk.code;
  const member = line("member", `member ${MEMBER_PERCENT}%`, used ? String(used.member) : "");
  const promo =
    kind === "premiere"
      ? line("code", code && used ? code.code : "promo code", used?.codeState === "refused" ? "refused" : "", "", "fail")
      : line("code", code && used ? `${code.code} ${code.percent}%` : "promo code", used ? (used.codeState === "none" ? "none" : String(used.code)) : "");
  return [member, promo, line("cap", `cap ${cap}%`, used ? String(used.cap) : "")];
}

function capNote(d: Discount): string {
  const asked = d.member.plus(d.code);
  return asked.cents > d.cap.cents ? `${asked} is over the cap` : "";
}

export function priceLines(desk: Desk): Line[] {
  const { price, show } = desk;
  const d = price?.discount ?? null;
  const zone = price ? show.zoneOf(price.seat) : "";
  const inline = desk.variant === "policy" || desk.variant === "spec";
  const base = line("base", price ? `seat ${price.seat}${inline ? `, ${zone}` : ""}` : "seat", price ? String(price.base) : "", inline ? "" : zone);
  const paid = line("price", "price", price && d ? String(price.base.minus(d.total)) : "", "", "write");
  if (desk.variant === "policy") return [base, line("discount", price ? `${show.discounts} discounts` : "discounts", d ? String(d.total) : ""), paid];
  const [member, code, cap] = discountLines(desk, desk.price ? show.discounts : "standard");
  const note = (l: Line, text: string): Line => ({ ...l, cells: [l.cells[0]!, l.cells[1]!, text] });
  return [base, member!, code!, d ? note(cap!, capNote(d)) : cap!, paid];
}

function barOf(desk: Desk): Bar | null {
  const { price } = desk;
  if (!price) return null;
  const d = price.discount;
  return { base: price.base.cents, member: d?.member.cents ?? 0, code: d?.code.cents ?? 0, given: d?.total.cents ?? 0, pay: d ? `${price.base.minus(d.total)} to pay` : `${price.base}`, off: String(d?.total ?? "") };
}

function drawBar(pen: Pen, bar: Bar | null, was: Bar | null | undefined, y: number, w: number, h: number): void {
  const frame = pen.put("rect", "bar-frame", { x: 0.5, y: y + 0.5, width: w - 1, height: h - 1, rx: 1.5 });
  frame.style.fill = "none";
  frame.style.stroke = "var(--line-strong)";
  frame.style.strokeDasharray = bar ? "none" : "3 3";
  if (!bar) return;
  const scale = (w - 1) / bar.base;
  const at = (cents: number): number => 0.5 + (bar.base - cents) * scale;
  const asked = bar.member + bar.code;
  const kept = pen.put("rect", "bar-kept", { x: 0.5, y: y + 0.5, width: at(bar.given) - 0.5, height: h - 1, rx: 1.5 });
  kept.style.fill = "rgb(255 178 62 / 0.14)";
  kept.style.stroke = "var(--bp-write)";
  if (!was) pen.grow(kept, "left");
  if (asked > 0) {
    const piece = (key: string, from: number, to: number): void => {
      if (to <= from) return;
      const fresh = !pen.has(key);
      const el = pen.put("rect", key, { x: at(to), y: y + 0.5, width: (to - from) * scale, height: h - 1 });
      el.style.fill = "url(#bp-dots-read)";
      el.style.stroke = "var(--bp-read)";
      if (fresh) pen.grow(el, "right");
    };
    piece("bar-member", 0, Math.min(bar.member, bar.given));
    piece("bar-code", bar.member, Math.min(asked, bar.given));
    if (asked > bar.given) {
      const x = at(asked);
      const cut = pen.put("rect", "bar-over", { x, y: y + 0.5, width: at(bar.given) - x, height: h - 1 });
      cut.style.fill = "none";
      cut.style.stroke = "var(--bp-read)";
      cut.style.strokeDasharray = "2.5 2.5";
      pen.line("bar-cross", `M${x + 3} ${y + 4}L${at(bar.given) - 3} ${y + h - 4}M${at(bar.given) - 3} ${y + 4}L${x + 3} ${y + h - 4}`, "stroke:var(--muted)");
    }
    pen.line("bar-cap", `M${at(bar.given)} ${y - 4}V${y + h + 4}`, "stroke:var(--text);stroke-width:1.4");
    if (h > 20) pen.text("bar-off", w, y + h + 15, `${bar.off} off`, { end: true, tone: "read" });
  }
  pen.text("bar-pay", 8, y + h / 2 + 4, bar.pay, { tone: "write" });
}

export function priceSheet(desk: Desk, h: number): DrawPart {
  const compact = desk.variant === "spec";
  const pitch = h > 130 ? 20 : 15;
  const rows = priceLines(desk);
  const bar = compact || desk.variant === "policy" ? undefined : barOf(desk);
  const state = { rows, bar };
  return {
    kind: "draw",
    id: "price",
    h,
    state,
    draw(host, w, _h, was) {
      const before = was as typeof state | undefined;
      const pen = new Pen(host, Boolean(before));
      if (compact) {
        const stops = [{ x: 0 }, { x: AMOUNT - 6, end: true }, { x: AMOUNT - 6 }];
        const blank = (l: Line): Line => ({ ...l, cells: [l.cells[0]!, l.cells[1]!, ""] });
        lines(pen, "left", { x: 0, y: 0, w: AMOUNT - 6, pitch }, stops, rows.slice(0, 3).map(blank), before?.rows.slice(0, 3).map(blank));
        pen.line("fold", `M${w / 2} 0V${pitch * 3}`, "stroke:var(--line-strong)");
        lines(pen, "right", { x: w / 2 + 20, y: 0, w: AMOUNT - 6, pitch }, stops, rows.slice(3).map(blank), before?.rows.slice(3).map(blank));
      } else {
        const stops = desk.variant === "policy" ? [{ x: 0 }, { x: w, end: true }, { x: w }] : [{ x: 0 }, { x: AMOUNT, end: true }, { x: NOTE }];
        const shown = desk.variant === "policy" ? rows.map((l) => ({ ...l, cells: [l.cells[0]!, l.cells[1]!, ""] })) : rows;
        lines(pen, "line", { x: 0, y: 0, w: desk.variant === "policy" ? w : NOTE - 12, pitch }, stops, shown, before?.rows);
        const rule = pitch * (rows.length - 1) + 1;
        pen.line("sum", `M0 ${rule}H${desk.variant === "policy" ? w : AMOUNT}`, "stroke:var(--line-strong)");
        if (bar !== undefined) {
          const top = pitch * rows.length + 9;
          const height = Math.min(40, h - top - (h > 110 ? 18 : 2));
          drawBar(pen, bar, before?.bar, top, w, height);
        }
      }
      pen.sweep();
    },
  };
}

interface Places {
  readonly held: number | null;
  readonly wanted: number | null;
}

function drawPlaces(pen: Pen, p: Places, was: Places | undefined, y: number, size: number, gap: number): void {
  const pad = size < 12 ? 2 : 4;
  const total = Math.max(LIMIT + 1, (p.held ?? 0) + (p.wanted ?? 0));
  for (let i = 0; i < total; i++) {
    const x = i * (size + gap) + (i >= LIMIT ? 3 : 0);
    const held = i < (p.held ?? 0);
    const wanted = !held && i < (p.held ?? 0) + (p.wanted ?? 0);
    const over = i >= LIMIT;
    if (over && !wanted) continue;
    const key = `place-${i}`;
    const el = pen.put("rect", key, { x: x + 0.5, y: y + 0.5, width: size - 1, height: size - 1, rx: 1.5 });
    el.style.fill = held ? "rgb(236 232 223 / 0.42)" : wanted && !over ? (size < 12 ? "rgb(255 178 62 / 0.4)" : "url(#bp-dots-write)") : "none";
    el.style.stroke = held ? "none" : wanted ? (over ? "var(--bp-fail)" : "var(--bp-write)") : "var(--line-strong)";
    if (over) pen.line(`${key}-x`, `M${x + pad} ${y + pad}L${x + size - pad} ${y + size - pad}M${x + size - pad} ${y + pad}L${x + pad} ${y + size - pad}`, "stroke:var(--bp-fail);stroke-width:1.3");
    const had = was && i < (was.held ?? 0) + (was.wanted ?? 0);
    if (was && !had && (held || wanted)) pen.enter(el, 0, -6);
  }
  const edge = LIMIT * (size + gap) - gap / 2 + 1.5;
  pen.line("limit", `M${edge} ${y - 3}V${y + size + 3}`, "stroke:var(--text);stroke-width:1.4");
}

function listLines(list: readonly Listed[]): Line[] {
  return list.map((r) => ({
    key: String(r.customer),
    cells: [String(r.customer), r.member ? "member" : "not a member", `${r.tickets} + 1`, r.ok === null ? "" : r.ok ? "eligible" : "no"],
    tones: [undefined, r.ok === false && !r.member ? "fail" : undefined, r.tickets + 1 > LIMIT && r.ok !== null ? "fail" : undefined, r.ok ? "ok" : "fail"],
  }));
}

export function limitSheet(desk: Desk, h: number): DrawPart {
  const rule = desk.variant === "service" && desk.list && desk.checked ? listLines(desk.list) : null;
  const known = desk.facts.has("stage");
  const { held, wanted } = desk;
  const sum = held === null && wanted === null ? "tickets held + wanted" : `${held ?? "?"} held + ${wanted ?? 0} wanted${desk.after() === null ? "" : ` = ${desk.after()}`}`;
  const state = { rule, held, wanted, sum, over: desk.over(), stage: known ? (desk.show.stage === "general" ? "general sale" : "presale") : "", member: desk.facts.has("member") ? (desk.customer.member ? "member" : "not a member") : "" };
  return {
    kind: "draw",
    id: "limit",
    h,
    state,
    draw(host, w, _h, was) {
      const before = was as typeof state | undefined;
      const pen = new Pen(host, Boolean(before));
      if (rule) {
        lines(pen, "list", { x: 0, y: 0, w, pitch: 17 }, [{ x: 0 }, { x: 50 }, { x: 190 }, { x: w, end: true }], rule, before?.rule ?? undefined);
        pen.sweep();
        return;
      }
      const size = h >= 74 ? 24 : 17;
      const loose = h >= 74 ? 5 : 1;
      pen.text("sum", 0, 11, sum, { tone: state.over ? "fail" : held === null && wanted === null ? "muted" : "strong" });
      const width = (LIMIT + 1) * (size + 5);
      pen.text("most", width + 12, 22 + loose + size / 2, `at most ${LIMIT}`, { tone: "muted" });
      drawPlaces(pen, state, before, 18 + loose, size, 5);
      const y = 18 + loose + size + 14 + loose;
      pen.text("stage-name", 0, y, "sale stage", { tone: "muted" });
      pen.text("stage", 78, y, state.stage || "-", { tone: state.stage ? "read" : "muted" });
      pen.text("member-name", 196, y, "customer", { tone: "muted" });
      pen.text("member", 260, y, state.member || "-", { tone: state.member ? "read" : "muted" });
      pen.sweep();
    },
  };
}

function shortAnswer(desk: Desk): Line[] {
  const answer = desk.answers.get("within");
  const row = (key: string, text: string, tone: CellTone | undefined): Line => ({ key, cells: [text], tones: [tone] });
  if (desk.variant === "spec") return [row("count", answer?.text ?? `at most ${LIMIT}`, !answer ? "muted" : answer.ok === null ? "read" : answer.ok ? "ok" : "fail")];
  if (desk.list && desk.checked) return [row("count", `${desk.list.length} checked`, undefined), row("verdict", `${desk.list.filter((r) => r.ok).length} eligible`, "ok")];
  const after = desk.after();
  return [row("count", after === null ? `at most ${LIMIT}` : `${after} of ${LIMIT}`, after === null ? "muted" : undefined), row("verdict", desk.allowed === null ? "" : desk.allowed ? "allowed" : "refused", desk.allowed ? "ok" : "fail")];
}

export function smallPlaces(desk: Desk, h: number): DrawPart {
  const { held, wanted } = desk;
  const rows = shortAnswer(desk);
  const state = { held, wanted, rows };
  return {
    kind: "draw",
    id: "places",
    h,
    state,
    draw(host, w, _h, was) {
      const before = was as typeof state | undefined;
      const pen = new Pen(host, Boolean(before));
      drawPlaces(pen, state, before, 3, 8, 1.4);
      lines(pen, "answer", { x: 0, y: 19, w, pitch: 16 }, [{ x: 0 }], rows, before?.rows);
      pen.sweep();
    },
  };
}
