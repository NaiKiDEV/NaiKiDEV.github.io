import { Fragment, type CSSProperties } from "react";
import type { Entry, Pairs } from "./exchange.ts";
import type { Line } from "./json.ts";
import { bodyTop, CHAR, sheetPad, tableTop, titleOf, type Box, type Page, type Plan, type Sheet } from "./layout.ts";
import { statusClass } from "./Waterfall.tsx";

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

const LINE_STAGGER_MS = 16;
const BAR = { w: 4, gap: 1, thin: 2 } as const;

function place(box: Box, line: number, narrow: boolean): CSSProperties {
  return { left: box.x, top: box.y, width: box.w, height: box.h, "--line": `${line}px`, "--pad": `${sheetPad(narrow)}px` } as CSSProperties;
}

function Lines({ lines, linked }: { readonly lines: readonly Line[]; readonly linked: ReadonlySet<number> }) {
  return (
    <pre className="wm-lines">
      <code>
        {lines.map((line, i) => (
          <span key={i} className={linked.has(i) ? "wm-line is-linked" : "wm-line"} style={{ animationDelay: `${i * LINE_STAGGER_MS}ms` }}>
            {"  ".repeat(line.indent)}
            <span className="wm-text">
              {line.tokens.map((t, k) => (
                <span key={k} className={t.kind ? `wm-${t.kind}` : undefined}>
                  {t.text}
                </span>
              ))}
            </span>
            {"\n"}
          </span>
        ))}
      </code>
    </pre>
  );
}

function Fields({ sheet }: { readonly sheet: Sheet }) {
  return (
    <>
      {sheet.fields.map(([name, value]) => (
        <p key={name} className="wm-field">
          <span>{name}</span> <span className={value.includes("problem+json") ? "is-problem" : undefined}>{value}</span>
        </p>
      ))}
    </>
  );
}

function Bars({ values, top }: { readonly values: readonly number[]; readonly top: number }) {
  const w = values.length > 12 ? BAR.thin : BAR.w;
  return (
    <svg className="wm-bars" width={values.length * (w + BAR.gap)} height={12} aria-hidden="true">
      {values.map((v, i) => {
        const h = Math.max((v / top) * 11, 1);
        return <rect key={i} x={i * (w + BAR.gap)} y={12 - h} width={w} height={h} />;
      })}
    </svg>
  );
}

function Asked({ pairs }: { readonly pairs: Pairs }) {
  return (
    <div className="wm-table">
      <p className="wm-row wm-heads">
        <span />
        {pairs.columns.map((c) => (
          <span key={c}>{c}</span>
        ))}
      </p>
      {pairs.rows.map((row, i) => (
        <p key={i} className="wm-row">
          <span className="wm-index">{i}</span>
          {row.asked.map((v, k) => (
            <span key={k}>{v}</span>
          ))}
        </p>
      ))}
    </div>
  );
}

function Answered({ pairs, chosen, onChoose }: { readonly pairs: Pairs; readonly chosen: number; readonly onChoose: (index: number) => void }) {
  const top = Math.max(1, ...pairs.rows.flatMap((r) => r.series?.values ?? []));
  return (
    <div className="wm-table is-answered">
      <p className="wm-row wm-heads">
        <span />
        {pairs.columns.map((c) => (
          <span key={c}>{c}</span>
        ))}
        <span>{pairs.series}</span>
      </p>
      {pairs.rows.map((row, i) => (
        <button key={i} type="button" className="wm-row" aria-pressed={i === chosen} aria-label={`Location ${i}`} onClick={() => onChoose(i)} style={{ animationDelay: `${i * 45}ms` }}>
          <span className="wm-index">{i}</span>
          {row.answered.map((v, k) => (
            <span key={k}>{v}</span>
          ))}
          <span>{row.series && <Bars values={row.series.values} top={top} />}</span>
        </button>
      ))}
    </div>
  );
}

function linkPath(plan: Plan, page: Page, from: number, to: number): readonly [string, string] {
  const { line, narrow, request, response } = plan;
  const pad = sheetPad(narrow);
  const source = page.response.lines[from];
  const target = page.request.lines[to];
  if (!source || !target) return ["", ""];
  const y1 = response.y + bodyTop(page.response, line) + (from + 0.5) * line;
  const y2 = request.y + bodyTop(page.request, line) + (to + 0.5) * line;
  const x1 = response.x + pad + source.indent * 2 * CHAR - 5;
  if (narrow) {
    const x2 = request.x + pad + target.indent * 2 * CHAR - 5;
    const rail = 7;
    return [`M ${x1} ${y1} H ${rail + 5} Q ${rail} ${y1} ${rail} ${y1 - 5} V ${y2 + 5} Q ${rail} ${y2} ${rail + 5} ${y2} H ${x2}`, `M ${x2 - 4} ${y2 - 3} l 4 3 l -4 3`];
  }
  const length = target.tokens.reduce((n, t) => n + t.text.length, target.indent * 2);
  const x2 = request.x + pad + length * CHAR + 6;
  const mid = (request.x + request.w + response.x) / 2;
  const up = y2 < y1 ? -1 : 1;
  return [`M ${x1} ${y1} H ${mid + 5} Q ${mid} ${y1} ${mid} ${y1 + up * 5} V ${y2 - up * 5} Q ${mid} ${y2} ${mid - 5} ${y2} H ${x2}`, `M ${x2 + 4} ${y2 - 3} l -4 3 l 4 3`];
}

function Between({ entry, page, plan }: { readonly entry: Entry; readonly page: Page; readonly plan: Plan }) {
  const { request, response, line, narrow } = plan;
  const answered = entry.answeredAt !== null;
  const a = request.x + request.w;
  const b = response.x;
  const top = tableTop(line);
  return (
    <svg className="wm-between" width={plan.inner} height={plan.height} aria-hidden="true">
      {narrow ? (
        <path className="wm-out" d={`M ${plan.inner - 26} ${request.h} V ${response.y - 1} m -3 -4 l 3 4 l 3 -4`} />
      ) : (
        <path className="wm-out" d={`M ${a} 17 H ${b - 1} m -4 -3 l 4 3 l -4 3`} />
      )}
      {answered && (narrow ? <path className="wm-in" d={`M ${plan.inner - 14} ${response.y} V ${request.h + 1} m -3 4 l 3 -4 l 3 4`} /> : <path className="wm-in" d={`M ${b} 28 H ${a + 1} m 4 -3 l -4 3 l 4 3`} />)}
      {answered &&
        !narrow &&
        page.pairs?.rows.map((_, i) => <path key={i} className="wm-pair" style={{ animationDelay: `${i * 45}ms` }} d={`M ${a} ${top + (i + 0.5) * line} H ${b}`} />)}
      {page.links.map((l) => {
        const [route, tip] = linkPath(plan, page, l.from, l.to);
        return (
          <Fragment key={`${l.from}-${l.to}`}>
            <path className="wm-link" pathLength={1} d={route} />
            <path className="wm-tip" d={tip} />
          </Fragment>
        );
      })}
    </svg>
  );
}

interface Props {
  readonly entry: Entry | null;
  readonly page: Page | null;
  readonly plan: Plan;
  readonly chosen: number;
  readonly onChoose: (index: number) => void;
}

const NONE: ReadonlySet<number> = new Set();

export function Sheets({ entry, page, plan, chosen, onChoose }: Props) {
  const { request, response, line, narrow } = plan;
  if (!entry || !page) {
    return (
      <div className="wm" style={{ height: plan.height, width: plan.inner }}>
        <section className="wm-sheet is-waiting" style={place(request, line, narrow)} aria-label="Request">
          <p className="wm-title is-quiet">Request</p>
        </section>
        <section className="wm-sheet is-waiting" style={place(response, line, narrow)} aria-label="Response">
          <p className="wm-title is-quiet">Response</p>
        </section>
      </div>
    );
  }
  const { method, path } = titleOf(entry.exchange);
  const { status, failed } = entry.exchange;
  const answered = entry.answeredAt !== null;
  return (
    <div className="wm" style={{ height: plan.height, width: plan.inner }}>
      <section key={`asked-${entry.id}`} className="wm-sheet" style={place(request, line, narrow)} aria-label="Request">
        <p className="wm-title">
          <b>{method}</b> {path}
        </p>
        <Fields sheet={page.request} />
        {page.pairs && <Asked pairs={page.pairs} />}
        {page.request.empty ? <p className="wm-none">No body</p> : <Lines lines={page.request.lines} linked={new Set(page.links.map((l) => l.to))} />}
      </section>
      <section key={`answer-${entry.id}-${answered}`} className={answered ? "wm-sheet is-answer" : "wm-sheet is-waiting"} style={place(response, line, narrow)} aria-label="Response">
        <p className={`wm-title ${statusClass(entry)}`}>
          {failed ?? (status === undefined ? "waiting" : <><b>{status}</b> {REASONS[status] ?? ""}</>)}
        </p>
        <Fields sheet={page.response} />
        {answered && page.pairs && <Answered pairs={page.pairs} chosen={chosen} onChoose={onChoose} />}
        {page.response.empty ? <p className="wm-none">No body</p> : <Lines key={chosen} lines={page.response.lines} linked={page.links.length > 0 ? new Set(page.links.map((l) => l.from)) : NONE} />}
      </section>
      <Between key={`between-${entry.id}-${answered}`} entry={entry} page={page} plan={plan} />
    </div>
  );
}
