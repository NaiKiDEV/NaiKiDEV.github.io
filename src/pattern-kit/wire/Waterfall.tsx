import { useEffect, useRef, type CSSProperties } from "react";
import { pathOf, type Entry } from "./exchange.ts";
import { AXIS_HEIGHT } from "./layout.ts";

export function statusClass(entry: Entry): string {
  const { status, failed } = entry.exchange;
  if (failed !== undefined) return "is-bad";
  if (status === undefined) return "is-out";
  return status >= 400 ? "is-bad" : "is-good";
}

function Bar({ entry, axis }: { readonly entry: Entry; readonly axis: number }) {
  const { offset, sentAt, answeredAt } = entry;
  const lasted = answeredAt === null ? null : answeredAt - sentAt;
  const width = lasted === null ? axis - offset : lasted;
  const style: CSSProperties = { left: `${(offset / axis) * 100}%`, width: `${(width / axis) * 100}%` };
  if (lasted === null) {
    style.animationDuration = `${width}ms`;
    style.animationDelay = `${sentAt - performance.now()}ms`;
  }
  return (
    <span className={`wf-bar ${statusClass(entry)}`} style={style}>
      {lasted !== null && <span className="wf-ms">{Math.round(lasted)} ms</span>}
    </span>
  );
}

interface Props {
  readonly entries: readonly Entry[];
  readonly chosen: Entry | null;
  readonly rows: number;
  readonly rowHeight: number;
  readonly axis: number;
  readonly tight: boolean;
  readonly onPick: (id: number) => void;
}

export function Waterfall({ entries, chosen, rows, rowHeight, axis, tight, onPick }: Props) {
  const list = useRef<HTMLOListElement>(null);
  const last = entries.at(-1)?.id;
  const marks = Array.from({ length: axis / 200 + 1 }, (_, i) => i * 200);

  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [last]);

  return (
    <div className="wf" style={{ "--row": `${rowHeight}px`, "--marks": axis / 200 } as CSSProperties}>
      <div className="wf-axis" style={{ height: AXIS_HEIGHT }} aria-hidden="true">
        <span className="wf-scale">
          {marks.filter((ms) => !tight || ms === 0 || ms === axis).map((ms) => (
            <span key={ms} style={{ left: `${(ms / axis) * 100}%` }}>
              {ms === axis ? `${ms} ms` : ms}
            </span>
          ))}
        </span>
      </div>
      <ol className="wf-list" ref={list} style={{ height: rows * rowHeight }} aria-label="Requests">
        {entries.map((entry) => (
          <li key={entry.id} className={entry.first ? "is-first" : undefined}>
            <button type="button" aria-pressed={entry === chosen} onClick={() => onPick(entry.id)}>
              <span className="wf-name">
                <b>{entry.exchange.method}</b> {pathOf(entry.exchange.url)}
              </span>
              <span className={`wf-status ${statusClass(entry)}`}>{entry.exchange.failed !== undefined ? "Failed" : (entry.exchange.status ?? "")}</span>
              <span className="wf-track">
                <Bar entry={entry} axis={axis} />
              </span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
