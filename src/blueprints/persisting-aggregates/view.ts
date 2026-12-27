import type { Column, LinePart, Part, Row, RowsPart, View } from "../kit/types";
import type { OrderStore } from "./common";
import type { Attempt, Desk, Who } from "./desk";
import { documentPart } from "./document-view";
import { mapperPart, rowsPart, serializerPart, trackerPart } from "./mapping-view";
import { objectParts } from "./objects-view";
import { tableParts } from "./tables-view";

const NAMES: Readonly<Record<Who, string>> = { client: "app", psp: "provider" };

function told(desk: Desk, who: Who): LinePart {
  const line = desk.asks.get(who);
  return { kind: "line", id: "told", text: line?.text ?? "no request", tone: line?.tone ?? "muted" };
}

function held(desk: Desk): RowsPart {
  const rows = [...desk.holds].map(([who, { text, tone }]): Row => ({ key: who, cells: [NAMES[who], text], tone }));
  return { kind: "rows", id: "held", columns: [{ w: 66 }, { w: 132 }], rows: rows.length ? rows : [{ key: "none", cells: ["", ""] }], max: 2 };
}

function wrote(a: Attempt): string {
  if (a.read === null) return "a new row";
  return /^saved|^refused|^not committed/.test(a.result) ? `if version is ${a.read}` : "";
}

const WIDE: readonly Column[] = [
  { w: 90, label: "for" },
  { w: 104, label: "loaded" },
  { w: 144, label: "writes the order row" },
  { w: 110, label: "result" },
];
const NARROW: readonly Column[] = [
  { w: 62, label: "for" },
  { w: 54, label: "loaded" },
  { w: 96, label: "result" },
];

function attempts(desk: Desk, wide: boolean): RowsPart {
  const read = (a: Attempt): string => (a.read === null ? "nothing" : wide ? `version ${a.read}` : `${a.read}`);
  const rows = desk.attempts.map((a, i): Row => {
    const cells = wide ? [NAMES[a.who], read(a), wrote(a), a.result] : [NAMES[a.who], read(a), a.result];
    return { key: String(i), cells, tone: a.tone === "muted" ? "strong" : a.tone };
  });
  return { kind: "rows", id: "attempts", columns: wide ? WIDE : NARROW, rows, max: 3 };
}

const list = (id: string, widths: readonly number[], cells: readonly (readonly string[])[]): RowsPart => ({
  kind: "rows",
  id,
  columns: widths.map((w) => ({ w })),
  rows: cells.map((row, i) => ({ key: String(i), cells: row })),
});

const MAPPING = list("mapping", [66, 142], [
  ["Money", "two columns"],
  ["SeatId", "to and from text"],
  ["Fees", "a table of their own"],
  ["version", "checked on update"],
]);

export function view(variant: string, { desk, db }: OrderStore): View {
  const wide = variant !== "mapped";
  const common: Record<string, readonly Part[]> = {
    client: [told(desk, "client")],
    psp: [told(desk, "psp")],
    api: [held(desk)],
    performance: [list("performance", [77], [["id 12"], ["not loaded"]])],
    port: [list("port", [77], [["load(id)"], ["save(order)"]])],
    repo: [attempts(desk, wide)],
    ...objectParts(desk.shown, variant),
  };
  if (variant === "document") return { ...common, mapper: [serializerPart(desk)], "t-orders": [documentPart(db)] };
  if (variant === "records") return { ...common, mapper: [mapperPart(desk)], rows: [rowsPart(desk)], ...tableParts(db) };
  return { ...common, mapping: [MAPPING], tracker: [trackerPart(desk)], ...tableParts(db) };
}
