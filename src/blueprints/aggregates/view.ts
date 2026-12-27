import type { CellTone, Part, Row, RowsPart, View } from "../kit/types";
import type { Flow, Stored } from "./common";
import { copiesPart, type Copy } from "./copies-view";
import { PRICE, SeatId, list, plural } from "./domain";
import { gridPart, type GridRow } from "./grid-view";
import { INDEX_CELLS, indexPart } from "./index-view";
import type { Glyph } from "./marks";
import { indexAround } from "./pragmatic";
import type { Room, RuleId, Work } from "./room";
import { lockLog } from "./script";
import { SEATS } from "./seed";
import { lateRelease } from "./small";
import { storePart } from "./store-view";

const RULES: Readonly<Record<RuleId, string>> = { once: "Seat sold once", six: "At most 6 seats", pay: "10 minutes to pay" };
const RULE_XS = [0, 98, 196];

const HEADS: Readonly<Record<string, readonly [string, string]>> = {
  script: ["Lock", "Ended"],
  big: ["Read", "Saved as version"],
  small: ["Read", "Saved as version"],
  pragmatic: ["Read", "Saved"],
};

function rules(room: Room, piece: string, ids: readonly RuleId[]): Part {
  const [first, second] = room.works;
  const result = (work: Work | undefined, id: RuleId): GridRow["cells"][number] => {
    const check = work?.checks.get(`${piece}/${id}`);
    if (!work || !check) return { text: "" };
    return { text: check.text, glyph: check.state as Glyph, ...(work.buyer ? { tag: work.tag } : {}) };
  };
  return gridPart(`rules-${piece}`, {
    xs: RULE_XS,
    headH: 0,
    pitch: 17,
    rows: ids.map((id) => ({ key: id, cells: [{ text: RULES[id], name: true }, result(first, id), result(second, id)] })),
  });
}

function copies(room: Room, variant: string): Part {
  const copy = (w: Work | undefined): Copy | null =>
    w
      ? {
          title: w.title,
          count: w.attempts.length === 0 ? "" : plural(w.loaded, "row"),
          hall: w.hall,
          bound: w.bound,
          refused: w.refused,
          label: w.loaded < SEATS.length ? list(w.wants) : "",
          attempts: w.attempts.map((a) => ({ ...a })),
        }
      : null;
  return copiesPart({ heads: HEADS[variant]!, copies: [copy(room.works[0]), copy(room.works[1])] });
}

const STATUS: Readonly<Record<string, CellTone>> = { unpaid: "write", expired: "event" };

function orderRows(stored: Stored, title: string, max: number, versions: boolean): RowsPart {
  return {
    kind: "rows",
    id: "orders",
    title,
    columns: versions ? [{ w: 48 }, { w: 98 }, { w: 60 }, { w: 90, end: true }] : [{ w: 48 }, { w: 130 }, { w: 118, end: true }],
    rows: stored.orders.map((o): Row => {
      const tone = STATUS[o.status];
      return { key: String(o.id), cells: [String(o.id), list(o.seats), o.status, ...(versions ? [`version ${o.version}`] : [])], ...(tone ? { tone } : { tone: "muted" }) };
    }),
    max,
  };
}

function orders(room: Room): Part {
  const rows = room.works.flatMap((w, i): GridRow[] => {
    const later = room.works[i + 1]?.order;
    if (!w.order || (w.order.id === room.works[i - 1]?.order?.id && !w.checks.has("order/six"))) return [];
    const order = later?.id === w.order.id && later.status === "expired" ? later : w.order;
    const added = i > 0 && w.order.id === room.works[i - 1]?.order?.id;
    const check = w.checks.get("order/six");
    const tone = w.dropped ? "muted" : STATUS[order.status];
    return [
      {
        key: String(i),
        struck: w.dropped,
        cells: [
          { text: String(order.id), tone: "strong" },
          { text: added ? `with ${list(w.wants)}` : list(order.seats) },
          check ? { text: check.text, glyph: check.state } : { text: "" },
          { text: order.total },
          { text: w.dropped ? "dropped" : order.status, ...(tone ? { tone } : {}) },
        ],
      },
    ];
  });
  return gridPart("orders", { xs: [0, 40, 112, 206, 258], heads: ["", "", RULES.six, "", ""], headH: 20, pitch: 16, rows }, 2);
}

function values(room: Room): { seatid: Part[]; money: Part[] } {
  const [first, second] = room.works;
  const a = first?.wants[0];
  const b = second?.wants[0] ?? first?.wants[1];
  const pair = [a, b].flatMap((text, i) => (text ? [{ tag: i === 1 && second?.wants[0] ? second.tag : (first?.tag ?? ""), id: SeatId.parse(text) }] : []));
  const seatRows = pair.map(({ tag, id }, i): Row => ({ key: String(i), cells: [tag, String(id), `row ${id.row}`, `seat ${id.number}`] }));
  const moneyRows = pair.map(({ tag }, i): Row => ({ key: String(i), cells: [tag, String(PRICE), PRICE.currency] }));
  const same = pair.length === 2 && pair[0]!.id.equals(pair[1]!.id);
  const verdict = (equal: boolean): Part => ({ kind: "line", id: "equal", text: pair.length < 2 ? "" : equal ? "equal" : "different", tone: equal ? "ok" : "muted" });
  return {
    seatid: [{ kind: "rows", id: "ids", columns: [{ w: 16 }, { w: 30 }, { w: 44 }, { w: 45 }], rows: seatRows, max: 2 }, verdict(same)],
    money: [{ kind: "rows", id: "amounts", columns: [{ w: 16 }, { w: 46 }, { w: 40 }], rows: moneyRows, max: 2 }, verdict(pair.length === 2 && PRICE.equals(PRICE))],
  };
}

function buyers(room: Room): Record<string, Part[]> {
  const line = (who: "buyer-a" | "buyer-b"): Part[] => {
    const client = room.clients.get(who);
    return [{ kind: "line", id: "ask", text: client?.text ?? "no request", tone: client?.tone ?? "muted" }];
  };
  return { "buyer-a": line("buyer-a"), "buyer-b": line("buyer-b") };
}

function locks(): Part {
  return {
    kind: "rows",
    id: "locks",
    title: "Row locks",
    columns: [{ w: 48 }, { w: 130 }, { w: 118, end: true }],
    rows: lockLog()
      .slice(0, 6)
      .map((l): Row => ({ key: `${l.owner}-${l.key}`, cells: [String(l.owner), l.key, l.state], tone: l.state === "holds" ? "write" : l.state === "waits" ? "read" : "muted" })),
    max: 6,
  };
}

function hall(stored: Stored, title: string, count: string): Part {
  return storePart({ title, count, hall: stored.hall, bound: stored.bound, touched: stored.touched });
}

export function view(variant: string, flow: Flow): View {
  const room = flow.room();
  const stored = flow.stored();
  const parts: Record<string, readonly Part[]> = { ...buyers(room), seat: [copies(room, variant)] };
  if (variant === "script") {
    parts.buy = [rules(room, "buy", ["six", "once"])];
    parts.add = [rules(room, "add", ["six", "once"])];
    parts.job = [rules(room, "job", ["pay"])];
    parts.db = [hall(stored, "Seats", "a lock per row"), orderRows(stored, "Orders", 3, false), locks()];
  }
  if (variant === "big") {
    parts.performance = [rules(room, "performance", ["once", "six", "pay"]), orderRows(stored, "Placed orders", 3, false)];
    parts.db = [hall(stored, "Seats", `one version, ${flow.marks().performance?.replace("version ", "")}`), tables(stored)];
    Object.assign(parts, values(room));
  }
  if (variant === "small") {
    parts.order = [orders(room)];
    parts.hold = [rules(room, "hold", ["once"])];
    parts.job = [expiry(room)];
    parts.db = [hall(stored, "Seat holds", "a version per seat"), orderRows(stored, "Orders", 3, true)];
  }
  if (variant === "pragmatic") {
    parts.order = [orders(room), rules(room, "order", ["pay"])];
    parts.index = [rules(room, "index", ["once"]), indexPart(indexAround(INDEX_CELLS))];
    parts.db = [hall(stored, "Seats in an order", "a row per sold seat"), orderRows(stored, "Orders", 3, true)];
  }
  return parts;
}

function tables(stored: Stored): Part {
  return {
    kind: "rows",
    id: "tables",
    title: "Rows",
    columns: [{ w: 110 }, { w: 80 }, { w: 106, end: true }],
    rows: [
      { key: "p", cells: ["performance", "1", "has the version"], tone: "write" },
      { key: "s", cells: ["seats", String(SEATS.length), "no version"] },
      { key: "o", cells: ["placed orders", String(stored.placed ?? 0), "no version"] },
    ],
    max: 3,
  };
}

function expiry(room: Room): Part {
  const [first, second] = room.works;
  const late = lateRelease();
  const due = [first, second].map((w) => {
    const check = w?.checks.get("job/pay");
    return check && w ? { text: check.text, glyph: check.state, tag: w.tag } : { text: "" };
  });
  const now = late === "none" ? due[1]! : { text: late, glyph: late === "released" ? ("pass" as const) : ("fail" as const) };
  return gridPart("rules-job", { xs: RULE_XS, headH: 0, pitch: 17, rows: [{ key: "pay", cells: [{ text: RULES.pay, name: true }, due[0]!, now] }] });
}

