import { memo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Payload, QueryDef } from "./queries";

interface ObserverProps {
  readonly name: string;
  readonly def: QueryDef;
  readonly staleTime: number;
  readonly gcTime: number;
  readonly queryFn: () => Promise<Payload>;
}

const Observer = memo(function Observer({ name, def, staleTime, gcTime, queryFn }: ObserverProps) {
  const { data, isStale, fetchStatus } = useQuery({ queryKey: def.key, queryFn, staleTime, gcTime, meta: { part: name } });
  return (
    <span className="tq-part-view">
      <span className="tq-part-v">{data ? `v${data.version}` : "-"}</span>
      <span className="tq-part-stale" data-stale={isStale}>
        {isStale ? "stale" : "fresh"}
      </span>
      <span className="tq-part-fetch" data-fetch={fetchStatus}>
        {fetchStatus}
      </span>
    </span>
  );
});

interface PartProps extends ObserverProps {
  readonly mounted: boolean;
  readonly onToggle: () => void;
}

export function Part({ name, mounted, onToggle, ...observer }: PartProps) {
  return (
    <div className="tq-part">
      <button type="button" className="rd-btn tq-part-toggle" aria-pressed={mounted} onClick={onToggle}>
        {`<${name} />`}
      </button>
      {mounted ? (
        <Observer name={name} {...observer} />
      ) : (
        <span className="tq-part-view is-off">
          <span className="tq-part-v">not mounted</span>
        </span>
      )}
    </div>
  );
}
