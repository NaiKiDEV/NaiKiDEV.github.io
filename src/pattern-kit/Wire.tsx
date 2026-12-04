import type { ReactNode } from "react";
import { useLesson, type Exchange } from "./bus";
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

function pretty(body: string): { readonly text: string; readonly json: boolean } {
  try {
    return { text: JSON.stringify(JSON.parse(body), null, 2), json: true };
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

function Headers({ type }: { readonly type: string | undefined }) {
  if (!type) return null;
  const problem = type.startsWith(PROBLEM_JSON);
  return (
    <dl className="wr-headers">
      <dt>Content-Type</dt>
      <dd className={problem ? "wr-type is-problem" : "wr-type"}>{type}</dd>
    </dl>
  );
}

function Part({ title, line, children }: { readonly title: string; readonly line: ReactNode; readonly children: ReactNode }) {
  return (
    <section className="wr-part" aria-label={title}>
      <h3 className="wr-title">{title}</h3>
      <p className="wr-line">{line}</p>
      {children}
    </section>
  );
}

function Response({ exchange }: { readonly exchange: Exchange }) {
  const { status } = exchange;
  if (status === undefined) {
    return (
      <Part title="Response" line={<span className="wr-pending">Pending</span>}>
        {null}
      </Part>
    );
  }
  const line = (
    <>
      <span className={`wr-status ${statusClass(status)}`}>{status}</span>
      <span className="wr-reason">{REASONS[status] ?? ""}</span>
    </>
  );
  return (
    <Part title="Response" line={line}>
      <Headers type={exchange.responseType} />
      <Body body={exchange.responseBody} />
    </Part>
  );
}

export default function Wire() {
  const { traces } = useLesson();
  const trace = traces.findLast((t) => t.http !== undefined);
  const exchange = trace?.http;

  if (!trace || !exchange) {
    return (
      <div className="wr is-empty">
        <p className="wr-placeholder">No requests yet</p>
      </div>
    );
  }

  const request = (
    <>
      <span className="wr-method">{exchange.method}</span>
      <span className="wr-url">{exchange.url}</span>
    </>
  );

  return (
    <div className="wr">
      <div className="wr-scroll">
        <Part key={`${exchange.method} ${exchange.url} ${exchange.requestBody ?? ""}`} title="Request" line={request}>
          <Headers type={exchange.requestType} />
          <Body body={exchange.requestBody} />
        </Part>
        <Response key={trace.id} exchange={exchange} />
      </div>
    </div>
  );
}
