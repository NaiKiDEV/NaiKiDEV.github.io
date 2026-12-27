import { svg } from "../kit/sheets";
import type { DrawPart } from "../kit/types";
import type { Database, DocumentRow } from "./db";
import { bytes, type MoneyDoc, type OrderDoc } from "./document";
import { documents, inside } from "./layout";
import { CHAR, changedKeys, flash, words, type Area } from "./pen";

const TOP = inside(documents);
const PITCH = 15;

const documentY = {
  row: TOP + 8,
  order: [TOP + 38, TOP + 53, TOP + 68, TOP + 83, TOP + 98, TOP + 113],
  tickets: [TOP + 172, TOP + 187, TOP + 217],
  fees: [TOP + 253, TOP + 268, TOP + 298],
};

export const jsonY = {
  id: documentY.order[1]!,
  performance: documentY.order[2]!,
  status: documentY.order[3]!,
  total: documentY.order[4]!,
  tickets: documentY.tickets.slice(1),
  fees: documentY.fees.slice(1),
};

interface TextLine {
  readonly key: string;
  readonly y: number;
  readonly text: string;
  readonly edited: boolean;
}

interface State {
  readonly version: string;
  readonly size: string;
  readonly missed: string;
  readonly written: boolean;
  readonly lines: readonly TextLine[];
}

const money = (m: MoneyDoc): string => `{"amount":"${m.amount}","currency":"${m.currency}"}`;

function linesOf(doc: OrderDoc): { key: string; y: number; text: string }[] {
  const [open, id, performance, status, total, value] = documentY.order as [number, number, number, number, number, number];
  const items = <T>(name: string, ys: readonly number[], list: readonly T[], first: (item: T) => string, second: (item: T) => string, end: string) => [
    { key: name, y: ys[0]!, text: ` "${name}":[` },
    ...list.flatMap((item, i) => {
      const last = i === list.length - 1;
      return [
        { key: `${name} ${i} a`, y: ys[i + 1]!, text: `  {${first(item)},` },
        { key: `${name} ${i} b`, y: ys[i + 1]! + PITCH, text: `  ${second(item)}}${last ? end : ","}` },
      ];
    }),
  ];
  return [
    { key: "open", y: open, text: "{" },
    { key: "id", y: id, text: ` "id":${doc.id},` },
    { key: "performance", y: performance, text: ` "performance":${doc.performance},` },
    { key: "status", y: status, text: ` "status":"${doc.status}",` },
    { key: "total", y: total, text: ` "total":` },
    { key: "value", y: value, text: `  ${money(doc.total)},` },
    ...items("tickets", documentY.tickets, doc.tickets, (t) => `"number":${t.number},"seat":"${t.seat}"`, (t) => `"price":${money(t.price)}`, "],"),
    ...items("fees", documentY.fees, doc.fees, (f) => `"name":"${f.name}"`, (f) => `"price":${money(f.price)}`, "]}"),
  ];
}

function draw(host: SVGGElement, w: number, state: State, before: State | undefined): void {
  const y = documentY.row - TOP;
  const meta = svg("g");
  meta.append(
    ...words(0, y, "id", { tone: "muted" }),
    ...words(20, y, state.lines.length ? "1041" : ""),
    ...words(70, y, "version", { tone: "muted" }),
    ...words(124, y, state.version, { tone: state.written ? "write" : undefined }),
    ...words(138, y, state.missed, { tone: "fail" }),
    ...words(206, y, "document", { tone: "muted" }),
    ...words(w - state.size.length * CHAR, y, state.size, { tone: state.written ? "write" : undefined }),
    svg("line", { x1: 0, x2: w, y1: y + 12, y2: y + 12, stroke: "var(--line)" }),
  );
  const rewritten = before !== undefined && state.written && before.version !== state.version;
  const changed = changedKeys(before?.lines, state.lines);
  const washed: Area[] = rewritten ? [{ x: -3, y: y - 8, w: w + 6, h: 16, tone: "write" }] : [];
  const lines = state.lines.flatMap((line) => {
    const at = line.y - TOP;
    const text = line.text.trimStart();
    if (rewritten || changed.has(line.key)) washed.push({ x: -3, y: at - 7.5, w: w + 6, h: PITCH, tone: "write" });
    return words((line.text.length - text.length) * CHAR, at, text, { tone: line.edited ? "write" : undefined });
  });
  host.replaceChildren(meta, ...lines);
  flash(host, washed);
}

export function documentPart(db: Database): DrawPart {
  const row = [...db.documents.values()][0];
  const doc = row ? (JSON.parse(row.document) as OrderDoc) : null;
  const [change] = db.changes;
  const old = change?.before as DocumentRow | null | undefined;
  const before = new Set(old ? linesOf(JSON.parse(old.document) as OrderDoc).map((l) => l.text) : []);
  const written = change !== undefined;
  const state: State = {
    version: row ? String(row.version) : "",
    size: row ? `${bytes(row.document)} bytes` : "",
    missed: db.missed === null ? "" : `not ${db.missed}`,
    written,
    lines: doc ? linesOf(doc).map((l) => ({ ...l, edited: written && !before.has(l.text) })) : [],
  };
  return { kind: "draw", id: "json", h: documents.h - 39, state, draw: (host, w, _h, was) => draw(host, w, state, was as State | undefined) };
}
