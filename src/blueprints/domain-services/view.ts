import type { CellTone, DrawPart, Part, Row, View } from "../kit/types";
import { Pen, lines, type Line } from "../kit/lines";
import type { Desk, Fact } from "./desk";
import { discountLines, limitSheet, priceSheet, smallPlaces } from "./worksheet";

interface Noted {
  readonly text: string;
  readonly used: boolean;
  readonly tone: CellTone;
  readonly blank?: boolean;
}

function facts(items: readonly Noted[]): DrawPart {
  const state = { items };
  return {
    kind: "draw",
    id: "facts",
    h: 31,
    state,
    draw(host, w, _h, was) {
      const before = was as typeof state | undefined;
      const pen = new Pen(host, Boolean(before));
      const half = w / 2 + 7;
      items.forEach((item, i) => {
        const x = (i % 2) * half;
        const y = Math.floor(i / 2) * 16;
        const old = before?.items[i];
        const changed = Boolean(before) && JSON.stringify(old) !== JSON.stringify(item);
        if (changed) pen.wash(`wash-${i}`, x - 2, y, half - 6, 15, item.tone);
        else pen.put("rect", `wash-${i}`, { class: "bp-wash", x: x - 2, y, width: half - 6, height: 15 });
        const dot = pen.put("rect", `dot-${i}`, { x: x + 0.5, y: y + 5, width: 5, height: 5 });
        dot.style.fill = item.used ? `var(--bp-${item.tone})` : "none";
        dot.style.stroke = item.used ? `var(--bp-${item.tone})` : "var(--line-strong)";
        pen.text(`text-${i}`, x + 11, y + 11, item.text, { tone: item.used ? item.tone : item.blank ? "muted" : undefined });
      });
      pen.sweep();
    },
  };
}

function performance(desk: Desk): Part[] {
  const { show } = desk;
  const read = (fact: Fact): boolean => desk.facts.has(fact);
  const zone = desk.price ? show.zoneOf(desk.price.seat) : null;
  return [
    facts([
      { text: show.stage === "general" ? "general sale" : "presale", used: read("stage"), tone: "read" },
      { text: `stalls ${show.priceOf("A1")}`, used: read("price") && zone === "stalls", tone: "read" },
      { text: show.discounts, used: read("discounts"), tone: "read" },
      { text: `circle ${show.priceOf("K1")}`, used: read("price") && zone === "circle", tone: "read" },
    ]),
  ];
}

function customer(desk: Desk): Part[] {
  if (desk.list) {
    return [
      {
        kind: "cells",
        id: "customers",
        size: { w: 42, h: 21 },
        gap: 7,
        cells: desk.list.map((r) => ({ key: String(r.customer), text: String(r.customer), fill: r.ok === false ? "dash" : "empty", tone: r.ok ? "ok" : "muted" })),
      },
    ];
  }
  const { customer: c } = desk;
  return [
    facts([
      { text: String(c.id), used: false, tone: "read" },
      { text: c.member ? "member" : "not a member", used: desk.facts.has("member"), tone: "read" },
    ]),
  ];
}

function promo(desk: Desk): Part[] {
  const code = desk.w.codes.get("SPRING")!;
  return [
    facts([
      { text: code.code, used: false, tone: "read" },
      { text: `${code.percent}% off`, used: desk.facts.has("percent"), tone: "read" },
      { text: `to ${code.until}`, used: desk.facts.has("until"), tone: "read" },
    ]),
  ];
}

function order(desk: Desk): Part[] {
  const o = desk.order;
  if (desk.variant === "entity") {
    return [
      {
        kind: "rows",
        id: "order",
        columns: [{ w: 90 }, { w: 170 }, { w: 108, end: true }],
        rows: [{ key: "order", cells: o ? [String(o.id), `seat ${o.seats.join(", ")}`, String(o.total)] : ["number", "seats", "total"], tone: o ? "write" : "muted" }],
        max: 1,
      },
    ];
  }
  return [
    facts([
      { text: o ? String(o.id) : "number", used: Boolean(o), blank: !o, tone: "write" },
      { text: o ? String(o.total) : "total", used: Boolean(o), blank: !o, tone: "write" },
      { text: o ? `seat ${o.seats.join(", ")}` : "seats", used: Boolean(o), blank: !o, tone: "write" },
      { text: o ? `for ${o.customer}` : "customer", used: Boolean(o), blank: !o, tone: "write" },
    ]),
  ];
}

function booking(desk: Desk): Part[] {
  const rows: Row[] = desk.steps.map((s) => ({ key: s.key, cells: [s.key, s.text], tone: s.state === "idle" ? "muted" : s.state === "failed" ? "fail" : undefined }));
  return [{ kind: "rows", id: "steps", columns: [{ w: 64 }, { w: 304 }], rows, max: 6, keep: "first" }];
}

function repositories(desk: Desk): Part[] {
  const width = desk.variant === "spec" ? 190 : 244;
  if (desk.query) return [{ kind: "rows", id: "query", columns: [{ w: 190 }], rows: desk.query.map((text) => ({ key: text, cells: [text], tone: "read" })), max: 4 }];
  if (desk.list) {
    const rows: Row[] = desk.list.map((r) => ({ key: String(r.customer), cells: [String(r.customer), r.member ? "member" : "", `${r.tickets} held`] }));
    return [{ kind: "rows", id: "customers", columns: [{ w: 40 }, { w: 76 }, { w: width - 116, end: true }], rows, max: 4 }];
  }
  const counted = desk.held !== null;
  const mine = desk.w.orders.filter((o) => o.customer === desk.customer.id && o.show === desk.show.id);
  const total = mine.reduce((n, o) => n + o.seats.length, 0);
  const rows: Row[] = mine
    .filter((o) => counted || o.id === desk.order?.id)
    .map((o) => ({ key: String(o.id), cells: [String(o.id), o.seats.join(" ")], tone: o.id === desk.order?.id ? "write" : "read" }));
  return [{ kind: "rows", id: "orders", title: counted ? `orders of ${desk.customer.id}` : "orders", count: counted ? total === 1 ? "1 ticket" : `${total} tickets` : "", columns: [{ w: 50 }, { w: width - 50, end: true }], rows, max: 3 }];
}

function discounts(desk: Desk, kind: "standard" | "premiere"): Part[] {
  const rows: Line[] = discountLines(desk, kind).map((l) => ({ ...l, cells: [l.cells[0]!, l.cells[1]!] }));
  const state = { rows };
  return [
    {
      kind: "draw",
      id: "discount",
      h: 42,
      state,
      draw(host, w, _h, was) {
        const before = was as typeof state | undefined;
        const pen = new Pen(host, Boolean(before));
        lines(pen, "line", { x: 0, y: 0, w, pitch: 14 }, [{ x: 0 }, { x: w, end: true }], rows, before?.rows);
        pen.sweep();
      },
    },
  ];
}

function candidate(desk: Desk): Part[] {
  if (desk.list) {
    return [
      {
        kind: "rows",
        id: "list",
        columns: [{ w: 40 }, { w: 52, end: true }],
        rows: desk.list.map((r) => ({ key: String(r.customer), cells: [String(r.customer), r.ok ? "yes" : "no"], tone: r.ok ? "ok" : "muted" })),
        max: 4,
      },
    ];
  }
  const { checked } = desk;
  const rows: Row[] = [
    { key: "customer", cells: [checked ? `customer ${desk.customer.id}` : "customer"] },
    { key: "show", cells: [checked ? `performance ${desk.show.id}` : "performance"] },
    { key: "held", cells: [checked ? `holds ${desk.held}` : "tickets held"] },
    { key: "wanted", cells: [checked ? `wants ${desk.wanted}` : "wanted"] },
  ];
  return [{ kind: "rows", id: "candidate", columns: [{ w: 93 }], rows: rows.map((r) => ({ ...r, tone: checked ? undefined : "muted" })), max: 4 }];
}

function answered(desk: Desk, piece: string, idle: readonly string[]): Part[] {
  const answer = desk.answers.get(piece);
  const texts = answer ? (desk.list || desk.purchase === null ? answer.text.split(/\s(?=AND )/) : [answer.text]) : idle;
  const tone: CellTone = !answer ? "muted" : answer.ok === null ? (desk.purchase ? "muted" : "read") : answer.ok ? "ok" : "fail";
  return [{ kind: "rows", id: "answer", columns: [{ w: piece === "sale" ? 84 : 114 }], rows: texts.map((text, i) => ({ key: String(i), cells: [text], tone })), max: idle.length }];
}

export function view(desk: Desk): View {
  const parts: Record<string, readonly Part[]> = {
    booking: booking(desk),
    repos: repositories(desk),
    order: order(desk),
    show: performance(desk),
    customer: customer(desk),
    promo: promo(desk),
    pricing: [priceSheet(desk, { "use-case": 172, entity: 93, service: 128, policy: 46, spec: 46 }[desk.variant])],
  };
  if (desk.variant === "policy") {
    parts.elig = [smallPlaces(desk, 52)];
    parts.std = discounts(desk, "standard");
    parts.prem = discounts(desk, "premiere");
  } else if (desk.variant === "spec") {
    parts.elig = candidate(desk);
    parts.within = [smallPlaces(desk, 36)];
    parts.sale = answered(desk, "sale", [""]);
    parts.general = answered(desk, "general", ["stage"]);
    parts.presale = answered(desk, "presale", ["stage", "membership"]);
  } else parts.elig = [limitSheet(desk, { "use-case": 80, entity: 58, service: 78 }[desk.variant])];
  return parts;
}
