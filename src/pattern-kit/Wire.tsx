import { useState, type ReactNode } from "react";
import { useLesson, type Exchange, type Trace } from "./bus";
import "./wire.css";

type TokenKind = "key" | "string" | "number" | "literal";

interface Token {
  readonly text: string;
  readonly kind?: TokenKind;
}

const PROBLEM_JSON = "application/problem+json";
const TOKEN = /("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b/g;

const REASONS: Record<number, string> = {
  200: "OK",
  201: "Created",
  202: "Accepted",
  204: "No Content",
  301: "Moved Permanently",
  304: "Not Modified",
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  405: "Method Not Allowed",
  409: "Conflict",
  413: "Content Too Large",
  415: "Unsupported Media Type",
  422: "Unprocessable Content",
  429: "Too Many Requests",
  500: "Internal Server Error",
  502: "Bad Gateway",
  503: "Service Unavailable",
  504: "Gateway Timeout",
};

const LIST_ROWS = 3;

function inline(value: unknown): boolean {
  return Array.isArray(value) && value.every((v) => v === null || typeof v !== "object");
}

function format(value: unknown, depth: number): string {
  const pad = "  ".repeat(depth + 1);
  const end = "  ".repeat(depth);
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    if (inline(value)) return `[${value.map((v) => JSON.stringify(v)).join(", ")}]`;
    return `[\n${value.map((v) => pad + format(v, depth + 1)).join(",\n")}\n${end}]`;
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value);
    if (entries.length === 0) return "{}";
    return `{\n${entries.map(([k, v]) => `${pad}${JSON.stringify(k)}: ${format(v, depth + 1)}`).join(",\n")}\n${end}}`;
  }
  return JSON.stringify(value);
}

function pretty(body: string): { readonly text: string; readonly json: boolean } {
  try {
    return { text: format(JSON.parse(body), 0), json: true };
  } catch {
    return { text: body, json: false };
  }
}

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let last = 0;
  for (const match of text.matchAll(TOKEN)) {
    const at = match.index ?? 0;
    if (at > last) tokens.push({ text: text.slice(last, at) });
    const [whole, str, colon, num, literal] = match;
    if (str !== undefined && colon !== undefined) {
      tokens.push({ text: str, kind: "key" }, { text: colon });
    } else if (str !== undefined) {
      tokens.push({ text: str, kind: "string" });
    } else if (num !== undefined) {
      tokens.push({ text: num, kind: "number" });
    } else if (literal !== undefined) {
      tokens.push({ text: literal, kind: "literal" });
    }
    last = at + whole.length;
  }
  if (last < text.length) tokens.push({ text: text.slice(last) });
  return tokens;
}

function statusClass(status: number): string {
  if (status >= 500) return "is-5xx";
  if (status >= 400) return "is-4xx";
  if (status >= 300) return "is-3xx";
  return "is-2xx";
}

interface Entry {
  readonly id: number;
  readonly exchange: Exchange;
}

function entries(traces: readonly Trace[]): Entry[] {
  const list: Entry[] = [];
  for (const trace of traces) {
    const exchange = trace.http;
    if (!exchange) continue;
    const done = exchange.status !== undefined || exchange.failed !== undefined;
    const open = done ? list.findLastIndex((e) => e.exchange.status === undefined && e.exchange.failed === undefined && e.exchange.method === exchange.method && e.exchange.url === exchange.url) : -1;
    if (open >= 0) list[open] = { id: list[open]!.id, exchange };
    else list.push({ id: trace.id, exchange });
  }
  return list;
}

function pathOf(url: string): string {
  const bare = url.split("?")[0] ?? url;
  try {
    return new URL(bare, "http://local").pathname;
  } catch {
    return bare;
  }
}

function hostOf(url: string): string | null {
  try {
    return /^https?:/.test(url) ? new URL(url).host : null;
  } catch {
    return null;
  }
}

function Outcome({ exchange }: { readonly exchange: Exchange }) {
  if (exchange.failed !== undefined) return <span className="wr-status is-5xx">Failed</span>;
  if (exchange.status === undefined) return <span className="wr-status is-pending">Pending</span>;
  return <span className={`wr-status ${statusClass(exchange.status)}`}>{exchange.status}</span>;
}

function Body({ body }: { readonly body: string | undefined }) {
  if (!body) return <p className="wr-none">No body</p>;
  const { text, json } = pretty(body);
  return (
    <pre className="wr-body">
      <code>
        {json
          ? tokenize(text).map((t, i) =>
              t.kind ? (
                <span key={i} className={`wr-${t.kind}`}>
                  {t.text}
                </span>
              ) : (
                t.text
              ),
            )
          : text}
      </code>
    </pre>
  );
}

function Fields({ rows }: { readonly rows: readonly (readonly [string, ReactNode])[] }) {
  if (rows.length === 0) return null;
  return (
    <dl className="wr-fields">
      {rows.map(([key, value], i) => (
        <div key={`${key}-${i}`}>
          <dt>{key}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function typeValue(type: string): ReactNode {
  return type.startsWith(PROBLEM_JSON) ? <span className="wr-problem">{type}</span> : type;
}

function RequestPart({ exchange }: { readonly exchange: Exchange }) {
  const at = exchange.url.indexOf("?");
  const query = at < 0 ? [] : Array.from(new URLSearchParams(exchange.url.slice(at + 1)));
  const host = hostOf(exchange.url);
  const rows: [string, ReactNode][] = [];
  if (host) rows.push(["Host", host]);
  for (const [k, v] of query) rows.push([k, v.split(",").join(", ")]);
  if (exchange.requestType) rows.push(["Content-Type", typeValue(exchange.requestType)]);
  return (
    <section className="wr-part" aria-label="Request">
      <h3 className="wr-title">Request</h3>
      <p className="wr-line">
        <span className="wr-method">{exchange.method}</span>
        <span className="wr-path">{pathOf(exchange.url)}</span>
      </p>
      <Fields rows={rows} />
      <Body body={exchange.requestBody} />
    </section>
  );
}

function ResponsePart({ exchange }: { readonly exchange: Exchange }) {
  const { status, failed } = exchange;
  let line: ReactNode;
  if (failed !== undefined) line = <span className="wr-status is-5xx">{failed}</span>;
  else if (status === undefined) line = <span className="wr-status is-pending">Waiting</span>;
  else
    line = (
      <>
        <span className={`wr-status ${statusClass(status)}`}>{status}</span>
        <span className="wr-reason">{REASONS[status] ?? ""}</span>
      </>
    );
  const done = status !== undefined && failed === undefined;
  return (
    <section className="wr-part" aria-label="Response">
      <h3 className="wr-title">Response</h3>
      <p className="wr-line">{line}</p>
      {done && <Fields rows={exchange.responseType ? [["Content-Type", typeValue(exchange.responseType)]] : []} />}
      {done && <Body body={exchange.responseBody} />}
    </section>
  );
}

export default function Wire() {
  const { traces } = useLesson();
  const list = entries(traces);
  const [picked, setPicked] = useState<number | null>(null);
  const latest = list.at(-1);
  const chosen = list.find((e) => e.id === picked) ?? latest;
  const shown = list.slice(-LIST_ROWS * 3).reverse();

  if (!chosen) {
    return (
      <div className="wr is-empty">
        <p className="wr-placeholder">No requests yet</p>
      </div>
    );
  }

  return (
    <div className="wr">
      <ol className="wr-list" aria-label="Requests">
        {shown.map((e) => (
          <li key={e.id}>
            <button type="button" className="wr-item" aria-pressed={e === chosen} onClick={() => setPicked(e === latest ? null : e.id)}>
              <span className="wr-method">{e.exchange.method}</span>
              <span className="wr-path">{pathOf(e.exchange.url)}</span>
              <Outcome exchange={e.exchange} />
            </button>
          </li>
        ))}
      </ol>
      <div className="wr-detail" key={chosen.id}>
        <RequestPart exchange={chosen.exchange} />
        <ResponsePart exchange={chosen.exchange} />
      </div>
    </div>
  );
}
