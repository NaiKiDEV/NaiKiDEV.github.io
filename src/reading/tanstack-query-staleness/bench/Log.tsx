import { emitHit } from "../../kit/hits";
import { groupRefs, lineId } from "../../kit/source";
import { seconds } from "./decide";
import { QUERIES } from "./queries";
import type { Entry } from "./recorder";

interface LogProps {
  readonly entries: readonly Entry[];
  readonly t0: number;
  readonly rows: number;
}

function Row({ entry, t0 }: { readonly entry: Entry; readonly t0: number }) {
  return (
    <div className="tq-entry" data-tone={entry.tone}>
      <span className="tq-entry-t">{seconds(entry.t - t0)}</span>
      <span className="tq-entry-key">{QUERIES.find((q) => q.id === entry.query)?.label ?? ""}</span>
      <span className="tq-entry-text">{entry.text}</span>
      <span className="tq-entry-refs">
        {groupRefs(entry.refs).map((group) => (
          <a key={group.file} href={`#${lineId(group.file, group.first)}`} onClick={() => emitHit({ refs: entry.refs, tone: entry.tone })}>
            {group.file} {group.label}
          </a>
        ))}
      </span>
    </div>
  );
}

export function Log({ entries, t0, rows }: LogProps) {
  const latest = entries[0];
  const label = latest ? [QUERIES.find((q) => q.id === latest.query)?.label, latest.text].filter(Boolean).join(" ") : "";
  return (
    <>
      <ol className="tq-log">
        {Array.from({ length: rows }, (_, slot) => {
          const entry = entries[slot];
          return <li key={slot}>{entry && <Row key={entry.id} entry={entry} t0={t0} />}</li>;
        })}
      </ol>
      <p className="visually-hidden" role="status">
        {label}
      </p>
    </>
  );
}
