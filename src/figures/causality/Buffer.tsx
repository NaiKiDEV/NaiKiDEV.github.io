import { setFocus } from "../kit/flags";
import { CAPACITY, FIGURE, type Snapshot } from "./scenario.ts";
import type { ChainView } from "./chain.ts";

const SLOT = 2;
const ROOM = 100 / SLOT;

interface Props {
  readonly snapshot: Snapshot;
  readonly view: ChainView;
}

export function Buffer({ snapshot, view }: Props) {
  const { kept, size } = snapshot;
  const over = Math.min(size, ROOM) - CAPACITY;
  const newest = kept.at(-1)?.entry.seq;
  return (
    <div className="cz-buffer" onPointerEnter={() => setFocus(FIGURE, "buffer")} onPointerLeave={() => setFocus(FIGURE, null)}>
      <span>buffer</span>
      <svg width="100%" height="12" aria-hidden="true">
        {Array.from({ length: CAPACITY }, (_, i) => (
          <line key={i} className="cz-slot" x1={`${i * SLOT}%`} x2={`${i * SLOT + SLOT * 0.72}%`} y1="10.5" y2="10.5" />
        ))}
        {kept.map((node) => {
          const { seq, kind } = node.entry;
          const lit = view.members.has(seq) ? (view.stuck === null ? " is-chain" : " is-stuck") : "";
          return (
            <rect
              key={seq}
              className={`cz-cell is-${kind}${lit}${seq === newest ? " is-newest" : ""}`}
              x={`${(seq % CAPACITY) * SLOT}%`}
              y={kind === "command" ? 1 : 4}
              width={`${SLOT * 0.72}%`}
              height={kind === "command" ? 8 : 5}
            />
          );
        })}
      </svg>
      <span className="cz-count">
        {kept.length}/{CAPACITY}
      </span>
      <span>index</span>
      <svg width="100%" height="12" aria-hidden="true">
        <line className="cz-slot" x1="0%" x2={`${CAPACITY * SLOT}%`} y1="6" y2="6" />
        <rect className="cz-index" x="0%" y="4" width={`${Math.min(size, CAPACITY) * SLOT}%`} height="4" />
        {over > 0 && <rect className="cz-index is-over" x={`${CAPACITY * SLOT}%`} y="4" width={`${over * SLOT}%`} height="4" />}
        <line className="cz-limit" x1={`${CAPACITY * SLOT}%`} x2={`${CAPACITY * SLOT}%`} y1="0" y2="12" />
      </svg>
      <span className={`cz-count${size > CAPACITY ? " is-wrong" : ""}`}>{size}</span>
    </div>
  );
}
