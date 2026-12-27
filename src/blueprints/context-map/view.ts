import type { Cell, CellTone, Part, Row, View } from "../kit/types";
import { exchange, type Link, type Side } from "./exchange";
import { MapWorld, type Neighbour } from "./map";
import { SEATS, legacySeat, seatFrom, type NewBooking, type SeatState, type World } from "./model";
import { plan, type PlanSeat } from "./plan";

const PRICE = "40.00 EUR";
const short = (price: string): string => price.replace(" EUR", "");

function counterPlan(w: World): Part {
  const seats = SEATS.map((seat): PlanSeat => {
    const b = w.counter.occupant(legacySeat(seat));
    if (!b) return { seat, fill: "empty" };
    return b.status === "HELD" ? { seat, fill: "half", tone: "write" } : { seat, fill: "full", tone: seat === w.focus ? "write" : "muted" };
  });
  return plan({ seats, focus: w.focus, legend: [{ text: "paid", fill: "full", tone: "write" }, ...(w.counter.holds ? [{ text: "held", fill: "half" as const, tone: "write" as const }] : [])] });
}

function salesPlan(w: World): Part {
  const fills: Readonly<Record<SeatState, PlanSeat["fill"]>> = { free: "empty", sold: "full", taken: "half", blocked: "cross" };
  const seats = SEATS.map((seat): PlanSeat => {
    const state = w.state(seat);
    if (w.wrong(seat)) return { seat, fill: state === "free" ? "dash" : fills[state], tone: "fail" };
    if (state === "blocked") return { seat, fill: "cross", tone: "write" };
    return { seat, fill: fills[state], tone: state === "free" ? undefined : seat === w.focus ? "write" : "muted" };
  });
  const legend: { text: string; fill: PlanSeat["fill"]; tone: CellTone }[] = [{ text: "sold", fill: "full", tone: "write" }];
  if (w.policy === "acl") legend.push({ text: "blocked", fill: "cross", tone: "write" });
  if (w.policy === "ohs") legend.push({ text: "taken", fill: "half", tone: "write" });
  return plan({ seats, focus: w.focus, legend });
}

const tone = (w: World, seat: string): CellTone => (seat === w.focus ? "strong" : "muted");

const WIDE = [{ w: 72 }, { w: 48 }, { w: 56 }, { w: 62 }, { w: 58, end: true }];
const NARROW = [{ w: 68 }, { w: 40 }, { w: 48, end: true }];

function bookings(w: World, list: readonly NewBooking[], wide: boolean): Row[] {
  return list.map((b) => ({ key: b.ref, cells: wide ? [b.ref, b.seat, b.price, b.status, b.channel.toLowerCase()] : [b.ref, b.seat, b.status], tone: tone(w, seatFrom(b.seat)) }));
}

function legacy(w: World): Part[] {
  const wide = w.policy === "conformist";
  const words: Cell[] = w.counter.statuses().map((text) => ({ key: text === w.counter.paid ? "paid" : text, text, tone: text === "SETTLED" || text === "HELD" ? "write" : "muted" }));
  return [
    { kind: "rows", id: "bookings", title: "bookings", columns: wide ? WIDE : NARROW, rows: bookings(w, w.counter.bookings, wide), max: 6 },
    { kind: "cells", id: "statuses", title: "statuses", count: w.counter.upgraded ? "upgraded" : "", cells: words, size: { w: 50, h: 18 }, gap: 3 },
    counterPlan(w),
  ];
}

const MEANS: Readonly<Record<string, readonly [string, string]>> = {
  conformist: ["sold if the status is", "PAID"],
  acl: ["sold if", "it has a record"],
  ohs: ["taken by an event", "SeatTaken"],
};

function sales(w: World): Part[] {
  const [text, value] = MEANS[w.policy]!;
  return [salesPlan(w), { kind: "line", id: "means", text, value, tone: "strong" }];
}

function records(w: World): Part[] {
  if (w.policy === "conformist") return [{ kind: "rows", id: "records", columns: WIDE, rows: bookings(w, w.copies, true), max: 5 }];
  const rows: Row[] = [];
  if (w.policy === "acl") {
    for (const s of w.counterSales.values()) rows.push({ key: s.ref, cells: [s.ref, s.seat, short(s.price), "counter"], tone: tone(w, s.seat) });
    for (const [seat, ref] of w.blocked) rows.push({ key: ref, cells: [ref, seat, "", "parked"], tone: "fail" });
  } else for (const seat of w.taken) if (!w.orders.has(seat)) rows.push({ key: seat, cells: ["counter", seat, "", "taken"], tone: tone(w, seat) });
  for (const o of w.orders.values()) rows.push({ key: String(o.id), cells: [String(o.id), o.seat, "45.00", "online"], tone: tone(w, o.seat) });
  return [{ kind: "rows", id: "records", columns: [{ w: 62 }, { w: 28 }, { w: 40 }, { w: 48, end: true }], rows, max: 5 }];
}

function translator(w: World): Part[] {
  const c = w.crossing!;
  const { booking: b } = c;
  const known = c.out || Boolean(c.inbound?.ok);
  const bad: CellTone = "fail";
  const left: Side[] = [
    { key: "seat", text: b.seat },
    { key: "price", text: b.price },
    { key: "status", text: b.status, tone: known ? undefined : bad },
    { key: "ref", text: b.ref },
  ];
  const right: Side[] = [
    { key: "seat", text: seatFrom(b.seat) },
    { key: "price", text: `${b.price.replace(",", ".")} EUR` },
    { key: "status", text: known ? "sold" : "no rule", tone: known ? undefined : bad },
    { key: "ref", text: c.out ? `order ${c.order}` : b.ref },
  ];
  const links: Link[] = left.map((s) => ({ from: s.key, to: s.key, broken: s.key === "status" && !known }));
  const rules: Row[] = Object.entries(w.translations).map(([status, meaning]) => ({ key: status, cells: [status, meaning], tone: status === b.status ? "read" : "muted" }));
  if (!known) rules.push({ key: b.status, cells: [b.status, "no rule"], tone: "fail" });
  return [
    exchange({ id: `${b.ref}${c.out}`, titles: ["Counter's words", "Sales' words"], left, right, links, out: c.out }),
    { kind: "rows", id: "rules", title: "status rules", columns: [{ w: 100 }, { w: 100, end: true }], rows: rules, max: 3 },
  ];
}

function host(w: World): Part[] {
  const c = w.crossing!;
  const { booking: b } = c;
  const paid = c.published?.some((p) => p.type === "TicketPaid");
  const left: Side[] = [
    { key: "seat", text: b.seat },
    { key: "status", text: b.status },
    { key: "ref", text: b.ref },
  ];
  const right: Side[] = c.out ? [{ key: "take", text: `take ${seatFrom(b.seat)}` }] : [{ key: "seat", text: `${seatFrom(b.seat)} taken` }, paid ? { key: "ticket", text: `ticket ${seatFrom(b.seat)} paid` } : { key: "ticket", text: "no ticket", tone: "muted" }];
  const links: Link[] = c.out
    ? left.map((s) => ({ from: s.key, to: "take" }))
    : [{ from: "seat", to: "seat" }, { from: "status", to: "seat" }, ...(paid ? [{ from: "status", to: "ticket" }, { from: "ref", to: "ticket" }] : [])];
  const rules: Row[] = Object.entries(w.host).map(([status, types]) => ({ key: status, cells: [status, types.join(", ")], tone: status === b.status ? "read" : "muted" }));
  return [
    exchange({ id: `${b.ref}${c.out}`, titles: ["Counter's words", "published"], left, right, links, out: c.out }),
    { kind: "rows", id: "rules", title: "status rules", columns: [{ w: 54 }, { w: 146, end: true }], rows: rules, max: 3 },
  ];
}

function language(w: World): Part[] {
  const fields = { SeatTaken: "seat", SeatReleased: "seat", TicketPaid: "seat, barcode" } as const;
  return [
    {
      kind: "rows",
      id: "messages",
      columns: [{ w: 86 }, { w: 94, end: true }],
      rows: Object.entries(fields).map(([type, text]) => ({ key: type, cells: [type, text], tone: w.sent.has(type as keyof typeof fields) ? "event" : "muted" })),
      max: 3,
    },
  ];
}

function entry(w: World): Part[] {
  if (w.policy === "conformist") {
    const q = w.question;
    return [
      { kind: "line", id: "rule", text: "lets a guest in if the counter system says", value: "PAID", tone: "strong" },
      {
        kind: "rows",
        id: "asked",
        columns: [{ w: 120, label: "ticket" }, { w: 200, label: "the counter system says" }, { w: 144, label: "answer", end: true }],
        rows: q ? [{ key: q.ref, cells: [q.ref, q.status, q.admit ? "let in" : "turned away"], tone: q.admit ? "strong" : "fail" }] : [],
        max: 1,
      },
    ];
  }
  const cells: Cell[] = [...w.tickets].map(([barcode, seat]) => ({ key: barcode, text: `${barcode} ${seat}`, tone: seat === w.focus ? "event" : "muted" }));
  return [{ kind: "cells", id: "tickets", title: "tickets", count: `${cells.length}`, cells, size: { w: 88, h: 18 }, gap: 5 }];
}

const NAMES: Readonly<Record<Neighbour, string>> = { catalogue: "Catalogue", memberships: "Memberships", legacy: "Counter system", payments: "Payments", psp: "Provider", entry: "Entry" };

function table(w: MapWorld, id: string, from: readonly Neighbour[], max: number): Part {
  const rename = w.mode === "rename";
  return {
    kind: "rows",
    id,
    columns: [{ w: 112, label: "Context" }, { w: 196, label: rename ? "Renamed status" : "What crosses" }, { w: 160, label: rename ? "Change in Sales" : "Whose words", end: true }],
    rows: w.lines.filter((l) => from.includes(l.with)).map((l) => ({ key: l.with, cells: [NAMES[l.with], l.what, l.work], tone: l.work === "every use of it" ? "write" : "strong" })),
    max,
  };
}

function map(w: MapWorld): View {
  const seats = SEATS.map((seat): PlanSeat => ({ seat, fill: "empty" }));
  const pair = (id: string, a: string, b: string, first: number, second: number, tone?: CellTone): Part => ({ kind: "rows", id, columns: [{ w: first }, { w: second, end: true }], rows: [{ key: id, cells: [a, b], tone }], max: 1 });
  const { words, sold, salesSays: says } = w;
  return {
    catalogue: [plan({ seats, focus: "C4", legend: [] }), pair("seat", "seat", "C4", 82, 82), pair("show", "show 12", words.catalogue, 82, 82, "strong")],
    legacy: [
      { kind: "rows", id: "bookings", title: "bookings", columns: NARROW.map((c, i) => (i === 2 ? { ...c, w: 64 } : c)), rows: [...["BK-20929 A/03", "BK-20930 A/04"], ...(sold ? ["WEB-1041 C/04"] : [])].map((text) => ({ key: text, cells: [...text.split(" "), words.legacy], tone: text.startsWith("WEB") ? "strong" : "muted" })), max: 3 },
      { kind: "cells", id: "statuses", title: "statuses", cells: [words.legacy, "CANC"].map((text, i) => ({ key: String(i), text, tone: text === "SETTLED" ? "write" : "muted" })), size: { w: 50, h: 18 } },
    ],
    memberships: [pair("member", "gold", words.memberships, 36, 52, "strong")],
    payments: [pair("payment", sold ? PRICE : "no charge", sold ? words.payments : "", 114, 114, "strong")],
    psp: [pair("charge", sold ? "4000 eur" : "no charge", sold ? words.psp : "", 114, 114, "strong")],
    sales: [
      {
        kind: "rows",
        id: "own",
        columns: [{ w: 112 }, { w: 196 }, { w: 160, end: true }],
        rows: [
          { key: "show", cells: ["show 12", says.show, "Catalogue's word"], tone: "strong" },
          { key: "member", cells: ["gold member", says.member, "agreed word"], tone: "strong" },
          { key: "order", cells: sold ? ["order 1041", `C4, ${PRICE}, ${says.order}`, "Sales' own word"] : ["no order", "", ""], tone: sold ? "strong" : "muted" },
        ],
        max: 3,
      },
      table(w, "lines", ["catalogue", "memberships", "legacy", "payments"], 4),
    ],
    entry: [pair("ticket", sold ? "T1041-C4" : "no ticket", sold ? "seat C4" : "", 176, 176, "strong"), pair("event", "TicketSold v1", "barcode, show, seat", 140, 212, "event")],
    merch: [pair("shirt", "T-shirt, M", "2 sold", 114, 114), pair("card", "shop card", "20.00 EUR", 114, 114)],
  };
}

export function view(w: World | MapWorld): View {
  if (w instanceof MapWorld) return map(w);
  const parts: Record<string, readonly Part[]> = { legacy: legacy(w), sales: sales(w), order: records(w), entry: entry(w) };
  if (w.policy === "acl") parts.translator = translator(w);
  if (w.policy === "ohs") Object.assign(parts, { host: host(w), pl: language(w) });
  return parts;
}
