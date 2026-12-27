import { useMemo, useRef, useSyncExternalStore } from "react";
import { useSize } from "../../../pattern-kit/use-size";
import { BUSTER, CACHE_KEY, FAMILIES, familyOf } from "../example/app/providers";
import { CLIMATE_STALE_MS, FORECAST_STALE_MS } from "../example/hooks/keys";
import { demoSnapshot, sizeOf, subscribeDemo, type RestoreRecord } from "../preview/demo";
import { bytes, shelfOf, span, type Saved } from "./entries";
import { Shelves, type FamilyView } from "./Shelves";
import { useNow, useStored } from "./use-stored";
import "./panel.css";

const STALE: Readonly<Record<string, number>> = { forecasts: FORECAST_STALE_MS, climate: CLIMATE_STALE_MS };

interface SavedEntry extends Saved {
  readonly family: string;
}

function RestoreLine({ restore }: { readonly restore: RestoreRecord | null }) {
  const text = restore ? `${restore.skew > 0 ? `${span(restore.skew)} later` : "Now"}, ${restore.kept} kept, ${restore.dropped.length} dropped` : "Not reloaded yet";
  return (
    <footer className="sg-restore">
      <span className="sg-label">Last restore</span>
      <span className={restore && restore.dropped.length > 0 ? "is-dropped" : ""}>{text}</span>
    </footer>
  );
}

export default function StoragePanel() {
  const { raw, client, memory } = useStored();
  const { open, opening, restore } = useSyncExternalStore(subscribeDemo, demoSnapshot);
  const now = useNow() + (open ? 0 : opening);
  const stage = useRef<HTMLDivElement>(null);
  const size = useSize(stage);
  const queries = useMemo<readonly SavedEntry[]>(
    () => (client?.clientState.queries ?? []).map((q) => ({ hash: q.queryHash, key: q.queryKey, updatedAt: q.state.dataUpdatedAt, size: sizeOf(q), family: familyOf(q) })),
    [client],
  );
  const families = [...FAMILIES].map(([name, { restoreMaxAge, maxEntries }]): FamilyView => {
    const rule = { stale: STALE[name] ?? 0, limit: restoreMaxAge, max: maxEntries };
    const shelf = shelfOf(rule, {
      saved: queries.filter((q) => q.family === name),
      held: open ? memory.filter((m) => familyOf({ queryKey: m.key }) === name) : [],
      gone: open ? (restore?.dropped ?? []).filter((d) => d.family === name) : [],
      now,
    });
    return { name, rule, shelf };
  });

  return (
    <div className={client ? "sg" : "sg is-empty"}>
      <header className="sg-head">
        <p className="sg-where">
          <span className="sg-label">IndexedDB</span>
          <code>{CACHE_KEY}</code>
        </p>
        <p className="sg-meta">
          <span key={client?.timestamp ?? 0} className="sg-saved">
            {client ? `Saved ${span(now - client.timestamp)} ago` : "Nothing saved"}
          </span>
          <span>{raw ? bytes(new Blob([raw]).size) : "0 B"}</span>
          <span>
            buster <code>{client?.buster ?? BUSTER}</code>
          </span>
        </p>
      </header>
      <div className="sg-stage" ref={stage}>
        {size && <Shelves size={size} families={families} />}
      </div>
      <RestoreLine restore={restore} />
    </div>
  );
}
