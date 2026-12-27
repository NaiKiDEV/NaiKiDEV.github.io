import type { Exchange } from "../bus.ts";
import type { Size } from "../use-size.ts";
import { hostOf, pairsOf, pathOf, pointerLinks, queryOf, type Link, type Pairs } from "./exchange.ts";
import { jsonLines, parse, textLines, wrap, type Line } from "./json.ts";

export interface Plan {
  readonly narrow: boolean;
  readonly rows: number;
  readonly rowHeight: number;
  readonly line: number;
  readonly inner: number;
  readonly request: Box;
  readonly response: Box;
  readonly height: number;
}

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface Sheet {
  readonly fields: readonly (readonly [string, string])[];
  readonly lines: readonly Line[];
  readonly tableRows: number;
  readonly empty: boolean;
}

export interface Page {
  readonly request: Sheet;
  readonly response: Sheet;
  readonly pairs: Pairs | null;
  readonly links: readonly Link[];
}

export const CHAR = 6.6;
export const AXIS_HEIGHT = 18;
const PAD = 14;
const GUTTER = 38;
const REQUEST_WIDTH = 212;
const NARROW = 520;
const TALL = 330;
const SHEET_PAD = { x: 10, y: 9 } as const;
const TITLE = 20;
const RULE = 9;

export function sheetPad(narrow: boolean): number {
  return narrow ? 18 : SHEET_PAD.x;
}

export function bodyTop(sheet: Sheet, line: number): number {
  return SHEET_PAD.y + TITLE + sheet.fields.length * line + RULE;
}

export function tableTop(line: number): number {
  return SHEET_PAD.y + TITLE + RULE + line;
}

function sheetHeight(sheet: Sheet, line: number): number {
  const table = sheet.tableRows > 0 ? (sheet.tableRows + 1) * line + RULE : 0;
  return bodyTop(sheet, line) + table + Math.max(sheet.lines.length, sheet.empty ? 1 : 0) * line + SHEET_PAD.y;
}

export function charsIn(width: number, narrow: boolean): number {
  return Math.floor((width - sheetPad(narrow) - SHEET_PAD.x - (narrow ? 4 : 0)) / CHAR);
}

export function pageOf(exchange: Exchange, chosen: number, requestChars: number, responseChars: number, narrow: boolean): Page {
  const pairs = pairsOf(exchange);
  const listed = new Set(pairs?.columns);
  const host = hostOf(exchange.url);
  const query = queryOf(exchange.url).filter(([name]) => !listed.has(name));
  const asked: [string, string][] = [];
  if (exchange.requestType && !narrow) asked.push(["content-type", exchange.requestType]);
  const requestLines = exchange.requestBody ? wrap(jsonOrText(exchange.requestBody), requestChars) : [];
  const answered = exchange.status !== undefined;
  const body = parse(exchange.responseBody);
  const shown = pairs && Array.isArray(body) ? (body as unknown[])[chosen] : body;
  const responseLines = !answered || !exchange.responseBody ? [] : wrap(shown === undefined ? textLines(exchange.responseBody) : jsonLines(shown), responseChars);
  const extra = pairs ? [...(host ? [["host", host] as const] : []), ...query] : query;
  return {
    pairs,
    request: {
      fields: asked,
      lines: pairs ? extra.flatMap(([k, v]) => wrap([{ indent: 0, pointer: null, tokens: [{ text: `${k} `, kind: "key" }, { text: v }] }], requestChars)) : requestLines,
      tableRows: pairs?.rows.length ?? 0,
      empty: requestLines.length === 0 && !pairs,
    },
    response: {
      fields: answered && exchange.responseType && !pairs ? [["content-type", exchange.responseType.split(";")[0] ?? ""]] : [],
      lines: responseLines,
      tableRows: pairs?.rows.length ?? 0,
      empty: answered && !exchange.responseBody,
    },
    links: pairs || !answered ? [] : pointerLinks(exchange, requestLines, responseLines),
  };
}

function jsonOrText(body: string): Line[] {
  const value = parse(body);
  return value === undefined ? textLines(body) : jsonLines(value);
}

export function frameOf(size: Size, paired: boolean): Pick<Plan, "narrow" | "rows" | "rowHeight" | "line" | "inner"> & { readonly requestWidth: number; readonly responseWidth: number; readonly room: number } {
  const narrow = size.width < NARROW;
  const tall = size.height >= TALL;
  const rows = tall && !narrow ? 3 : 2;
  const rowHeight = tall ? 24 : 21;
  const inner = size.width - PAD * 2;
  const requestWidth = narrow ? inner : Math.min(REQUEST_WIDTH, inner * 0.36);
  return {
    narrow,
    rows,
    rowHeight,
    line: narrow || !tall ? 15 : paired ? 17 : 20,
    inner,
    requestWidth,
    responseWidth: narrow ? inner : inner - requestWidth - GUTTER,
    room: size.height - rows * rowHeight - AXIS_HEIGHT - PAD * 1.5,
  };
}

export function planOf(size: Size, page: Page | null): Plan {
  const { requestWidth, responseWidth, room, ...rest } = frameOf(size, page?.pairs !== null && page !== null);
  const { narrow, line } = rest;
  const asked = page ? sheetHeight(page.request, line) : 0;
  const answered = page ? sheetHeight(page.response, line) : 0;
  if (narrow) {
    const top = Math.max(asked, room * 0.3);
    const gap = 11;
    const below = Math.max(answered, room - top - gap);
    return { ...rest, request: { x: 0, y: 0, w: requestWidth, h: top }, response: { x: 0, y: top + gap, w: responseWidth, h: below }, height: top + gap + below };
  }
  const height = Math.max(asked, answered, room);
  return { ...rest, request: { x: 0, y: 0, w: requestWidth, h: height }, response: { x: requestWidth + GUTTER, y: 0, w: responseWidth, h: height }, height };
}

export function titleOf(exchange: Exchange): { readonly method: string; readonly path: string } {
  return { method: exchange.method, path: pathOf(exchange.url) };
}
