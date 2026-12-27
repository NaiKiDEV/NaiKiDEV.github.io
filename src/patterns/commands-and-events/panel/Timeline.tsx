import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { useSize } from "../../../pattern-kit/use-size";
import type { Entry, Timeline as Recorder } from "../example/kernel/timeline";
import { PRODUCTS } from "../example/shop/catalog";
import { useSession } from "../preview/session";
import { benchesAt, peaks } from "./benches";
import { frameOf } from "./layout";
import { chainOf, derive, phaseAt, type Derived, type Row } from "./rows";
import { Stores } from "./Stores";
import { Strip } from "./Strip";
import { buildStrip } from "./strip-model";
import { usePlayhead } from "./use-playhead";
import "./panel.css";

const STORES = ["cart", "stock", "notices"] as const;
const ORDER = PRODUCTS.map((product) => product.id);
const NONE: readonly Entry[] = [];
const EMPTY: Readonly<Record<string, unknown>> = {};
const WIDE_SCALE = { step: 7, perMs: 0.11, char: 6.6 };
const NARROW_SCALE = { step: 4, perMs: 0.07, char: 6.6 };
const subscribeNothing = (): (() => void) => () => undefined;

function useEntries(timeline: Recorder | null): readonly Entry[] {
  return useSyncExternalStore(timeline?.subscribe ?? subscribeNothing, timeline?.entries ?? (() => NONE), () => NONE);
}

function statusText(row: Row, derived: Derived, cursor: number): string {
  if (row.kind === "event") return row.failed ? "" : "event";
  if (row.kind === "state") return "";
  const run = derived.runs.get(row.id);
  const phase = phaseAt(run, cursor) ?? "";
  if (phase === "waiting" && run && run.ahead > 0) return `waiting, ${run.ahead} ahead`;
  if (phase === "handled" && run?.startedAt != null && run.settledAt != null) return `handled in ${Math.round(run.settledAt - run.startedAt)} ms`;
  return phase;
}

function rowAt(derived: Derived, entries: readonly Entry[], cursor: number): Row | undefined {
  const event = entries[cursor]?.event;
  if (!event) return undefined;
  const own = derived.byId.get(event.id);
  if (own) return own;
  const data = event.data as { readonly id?: number; readonly command?: { readonly id: number } } | undefined;
  const id = data?.command?.id ?? data?.id;
  return id === undefined ? undefined : derived.byId.get(id);
}

export default function Timeline() {
  const session = useSession();
  const timeline = session?.timeline ?? null;
  const entries = useEntries(timeline);
  const derived = useMemo(() => derive(entries), [entries]);
  const head = usePlayhead(timeline, entries, derived);
  const [picked, setPicked] = useState<number | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const size = useSize(stage);

  useEffect(() => setPicked(null), [timeline]);

  const initial = timeline?.initial() ?? EMPTY;
  const stores = useMemo(() => (Object.keys(initial).length > 0 ? Object.keys(initial) : [...STORES]), [initial]);
  const pickedRow = picked === null ? undefined : derived.byId.get(picked);
  const cursor = pickedRow ? pickedRow.index : head;
  const chain = useMemo(() => (pickedRow ? chainOf(derived, pickedRow.id) : null), [derived, pickedRow]);
  const benches = useMemo(() => benchesAt(entries, derived, cursor, stores, initial, ORDER), [entries, derived, cursor, stores, initial]);
  const tops = useMemo(() => peaks(entries.slice(0, cursor + 1), ORDER), [entries, cursor]);
  const frame = size ? frameOf(size, stores.length) : null;
  const scale = frame?.narrow ? NARROW_SCALE : WIDE_SCALE;
  const model = useMemo(() => buildStrip(entries, derived, stores, scale), [entries, derived, stores, scale]);

  const row = pickedRow ?? rowAt(derived, entries, cursor);
  const status = row ? statusText(row, derived, cursor) : "";
  const name = row ? (row.kind === "state" ? "" : row.name) : "";
  const text = row?.text ?? "";
  const valueText = row ? [row.store, name, text, status].filter(Boolean).join(", ") : "empty";

  function move(event: KeyboardEvent<SVGRectElement>): void {
    if (event.key === "Escape" || event.key === "End") {
      if (pickedRow) event.preventDefault();
      setPicked(null);
      return;
    }
    const step = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 0;
    if (step === 0 && event.key !== "Home") return;
    event.preventDefault();
    const at = pickedRow ? derived.rows.indexOf(pickedRow) : derived.rows.length;
    const next = derived.rows[event.key === "Home" ? 0 : Math.min(Math.max(at + step, 0), derived.rows.length - 1)];
    if (next) setPicked(next.id);
  }

  const toggle = (id: number): void => setPicked((current) => (current === id ? null : id));

  return (
    <div className="tl">
      <div className="tl-stage" ref={stage}>
        {frame && (
          <svg width={frame.width} height={frame.height}>
            <defs>
              <pattern id="tl-dots" width="4" height="4" patternUnits="userSpaceOnUse">
                <circle cx="2" cy="2" r="0.8" />
              </pattern>
            </defs>
            <Stores frame={frame} benches={benches} peaks={tops} chain={chain} picked={picked} onPick={toggle} />
            <Strip
              frame={frame}
              model={model}
              derived={derived}
              stores={stores}
              cursor={cursor}
              chain={chain}
              picked={picked}
              valueText={valueText}
              onPick={toggle}
              onScrub={setPicked}
              onKeyDown={move}
            />
          </svg>
        )}
      </div>
      <div className="tl-read">
        <p>
          {row && <span className={`tl-read-store s-${row.store}`}>{row.store}</span>}
          {name && <span className={row?.kind === "event" ? "tl-read-name is-event" : "tl-read-name"}>{name}</span>}
          {text && <span className="tl-read-text">{text}</span>}
          {status && <span className="tl-read-status">{status}</span>}
        </p>
        <button type="button" disabled={!pickedRow} onClick={() => setPicked(null)}>
          Back to now
        </button>
      </div>
    </div>
  );
}
