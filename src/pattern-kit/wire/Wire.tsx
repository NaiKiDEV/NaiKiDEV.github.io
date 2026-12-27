import { useMemo, useRef, useState } from "react";
import { useLesson } from "../bus.ts";
import { useSize } from "../use-size.ts";
import { axisOf, entriesOf } from "./exchange.ts";
import { charsIn, frameOf, pageOf, planOf } from "./layout.ts";
import { Sheets } from "./Sheets.tsx";
import { Waterfall } from "./Waterfall.tsx";
import "./wire.css";

export default function Wire() {
  const { traces } = useLesson();
  const root = useRef<HTMLDivElement>(null);
  const size = useSize(root);
  const entries = useMemo(() => entriesOf(traces), [traces]);
  const [picked, setPicked] = useState<number | null>(null);
  const [location, setLocation] = useState({ entry: 0, index: 0 });
  const latest = entries.findLast((e) => e.first) ?? null;
  const chosen = entries.find((e) => e.id === picked) ?? latest;
  const index = chosen && location.entry === chosen.id ? location.index : 0;

  const page = useMemo(() => {
    if (!size || !chosen) return null;
    const { requestWidth, responseWidth, narrow } = frameOf(size, false);
    return pageOf(chosen.exchange, index, charsIn(requestWidth, narrow), charsIn(responseWidth, narrow), narrow);
  }, [size, chosen?.exchange, index]);
  const plan = size ? planOf(size, page) : null;

  return (
    <div className="wr" ref={root}>
      {plan && (
        <>
          <Waterfall entries={entries} chosen={chosen} rows={plan.rows} rowHeight={plan.rowHeight} axis={axisOf(entries)} tight={plan.narrow} onPick={(id) => setPicked(id === latest?.id ? null : id)} />
          <div className="wr-scroll">
            <Sheets entry={chosen} page={page} plan={plan} chosen={index} onChoose={(i) => chosen && setLocation({ entry: chosen.id, index: i })} />
          </div>
        </>
      )}
    </div>
  );
}
