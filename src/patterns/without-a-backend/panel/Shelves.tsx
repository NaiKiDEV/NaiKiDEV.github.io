import type { CSSProperties } from "react";
import { bytes, keyText, placeAt, shelfFrame, span, type Mark, type Rule, type Shelf, type ShelfFrame, type State } from "./entries";
import type { Size } from "../../../pattern-kit/use-size";

export interface FamilyView {
  readonly name: string;
  readonly rule: Rule;
  readonly shelf: Shelf;
}

const STATE_TEXT: Readonly<Record<State, string>> = { fresh: "fresh", stale: "stale", expired: "expired", dropped: "dropped", memory: "not saved" };
const UNIT = 512;
const SPARE_HEIGHT = 190;
const DOT = 4.4;

export const rowsOf = ({ rule }: { readonly rule: Rule }, spare: boolean): number => rule.max + (spare ? 1 : 0);

function describe({ name, rule, shelf }: FamilyView): string {
  const stale = Number.isFinite(rule.stale) ? `stale after ${span(rule.stale)}` : "never stale";
  return `${name}: ${stale}, dropped after ${span(rule.limit)}, ${shelf.kept} of ${rule.max} saved`;
}

function Block({ size }: { readonly size: number }) {
  const dots = Math.max(Math.round(size / UNIT), 1);
  return (
    <>
      {Array.from({ length: dots }, (_, i) => (
        <circle key={i} cx={(i >> 1) * DOT + 2} cy={(i % 2) * DOT - DOT / 2} r={1.7} />
      ))}
    </>
  );
}

function blockWidth(size: number | null): number {
  return size === null ? 14 : Math.ceil(Math.max(Math.round(size / UNIT), 1) / 2) * DOT + 5;
}

function noteOf(mark: Mark, rule: Rule, frame: ShelfFrame): readonly [string, string] {
  if (mark.state === "memory") return [mark.row < rule.max ? "" : "not saved", ""];
  if (mark.shared) return [String(mark.key[1]), frame.narrow ? "" : span(mark.age)];
  if (mark.size === null || (frame.narrow && (mark.state === "dropped" || Number.isFinite(rule.stale)))) return [span(mark.age), ""];
  return [span(mark.age), bytes(mark.size)];
}

function Entry({ mark, rule, frame, top }: { readonly mark: Mark; readonly rule: Rule; readonly frame: ShelfFrame; readonly top: number }) {
  const y = top + frame.head + (mark.row + 0.5) * frame.pitch;
  const x = placeAt(mark, rule, frame);
  const saved = mark.state !== "memory";
  const flip = saved && mark.state !== "dropped" && x > (frame.from + frame.limit) / 2 && x <= frame.limit;
  const link = saved ? (mark.held ? 0 : -1) : 1;
  const label = frame.narrow ? String(mark.key[1]) : keyText(mark.key);
  const [note, detail] = noteOf(mark, rule, frame);
  const gone = mark.state === "dropped" || mark.state === "expired";
  return (
    <g className={`sg-entry is-${mark.state}`} style={{ transform: `translate(0, ${y}px)` }} role="listitem" aria-label={`${keyText(mark.key)}, ${span(mark.age)}, ${mark.size === null ? "" : `${bytes(mark.size)}, `}${STATE_TEXT[mark.state]}`}>
      {!(gone && mark.shared) && (
        <text className="sg-key" x={frame.pad} y={4}>
          {label}
        </text>
      )}
      <path className="sg-link" d={`M ${frame.memory} 0 H ${frame.from - 5}`} pathLength={1} style={{ strokeDashoffset: link } as CSSProperties} />
      <circle className={mark.held ? "sg-held is-on" : "sg-held"} cx={frame.memory} cy={0} r={2.6} />
      <g className="sg-block" style={{ transform: `translate(${x}px, 0)` }}>
        {mark.size !== null && <Block size={mark.size} />}
        <text x={flip ? -6 : blockWidth(mark.size) - (saved ? 0 : 12)} y={4} textAnchor={flip ? "end" : "start"}>
          {note}
          {detail && (
            <tspan className="sg-detail" dx={6}>
              {detail}
            </tspan>
          )}
        </text>
      </g>
    </g>
  );
}

function Family({ view, frame, top, rows }: { readonly view: FamilyView; readonly frame: ShelfFrame; readonly top: number; readonly rows: number }) {
  const { name, rule, shelf } = view;
  const first = top + frame.head;
  const bottom = first + rule.max * frame.pitch;
  const end = first + rows * frame.pitch;
  const caption = first - 7;
  const stale = Number.isFinite(rule.stale) ? frame.from + (rule.stale / rule.limit) * (frame.limit - frame.from) : null;
  const full = shelf.kept >= rule.max;
  return (
    <g role="list" aria-label={describe(view)}>
      <text className="sg-name" x={frame.pad} y={caption}>
        {name}
      </text>
      {!frame.narrow && (
        <text className={full ? "sg-count is-full" : "sg-count"} x={frame.pad + name.length * 6.6 + 12} y={caption}>
          {shelf.kept} of {rule.max}
        </text>
      )}
      <text className="sg-caption" x={frame.memory} y={caption} textAnchor="middle">
        memory
      </text>
      <text className="sg-caption is-fresh" x={frame.from + (frame.narrow ? 6 : 0)} y={caption}>
        fresh
      </text>
      {stale !== null && (
        <text className="sg-caption is-stale" x={stale + 5} y={caption}>
          {frame.narrow ? span(rule.stale) : `${span(rule.stale)}, stale`}
        </text>
      )}
      <text className="sg-caption is-out" x={frame.limit + 5} y={caption}>
        {frame.narrow ? span(rule.limit) : `${span(rule.limit)}, dropped`}
      </text>
      <rect className="sg-zone is-live" x={frame.from} y={first} width={(stale ?? frame.limit) - frame.from} height={bottom - first} />
      {stale !== null && <rect className="sg-zone is-stale" x={stale} y={first} width={frame.limit - stale} height={bottom - first} />}
      <rect className="sg-zone is-out" x={frame.limit} y={first} width={frame.right - frame.limit} height={bottom - first} />
      {Array.from({ length: rule.max + 1 }, (_, i) => (
        <line key={i} className={i === rule.max ? "sg-shelf is-last" : "sg-shelf"} x1={i === 0 || i === rule.max ? frame.pad : frame.from} x2={frame.right} y1={first + i * frame.pitch} y2={first + i * frame.pitch} />
      ))}
      <path className="sg-axis" d={`M ${frame.from} ${first} V ${bottom}`} />
      {stale !== null && <path className="sg-axis is-stale" d={`M ${stale} ${first} V ${bottom}`} />}
      <path className="sg-axis is-out" d={`M ${frame.limit} ${first} V ${bottom}`} />
      {shelf.marks
        .filter((mark) => mark.row < rows)
        .map((mark) => (
          <Entry key={mark.id} mark={mark} rule={rule} frame={frame} top={top} />
        ))}
      {shelf.more > 0 && rows > rule.max && (
        <text className="sg-caption" x={frame.right} y={end - frame.pitch / 2 + 4} textAnchor="end">
          {shelf.more} more
        </text>
      )}
    </g>
  );
}

export function Shelves({ size, families }: { readonly size: Size; readonly families: readonly FamilyView[] }) {
  const rows = families.map((family, i) => rowsOf(family, i === 0 && size.height > SPARE_HEIGHT));
  const frame = shelfFrame(size.width, size.height, rows);
  return (
    <svg width={size.width} height={size.height}>
      <defs>
        {(["live", "stale", "out"] as const).map((zone, i) => (
          <pattern key={zone} id={`sg-${zone}`} width={5 - i} height={5 - i} patternUnits="userSpaceOnUse">
            <circle cx={(5 - i) / 2} cy={(5 - i) / 2} r={0.7} />
          </pattern>
        ))}
      </defs>
      {families.map((view, i) => (
        <Family key={view.name} view={view} frame={frame} top={frame.tops[i] ?? 0} rows={rows[i] ?? 0} />
      ))}
    </svg>
  );
}
