import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { nextPan, type Frame } from "./layout";
import type { Derived } from "./rows";
import { nearest, type StripModel } from "./strip-model";

const FAR = 6000;

interface StripProps {
  readonly frame: Frame;
  readonly model: StripModel;
  readonly derived: Derived;
  readonly stores: readonly string[];
  readonly cursor: number;
  readonly chain: ReadonlySet<number> | null;
  readonly picked: number | null;
  readonly valueText: string;
  readonly onPick: (id: number) => void;
  readonly onScrub: (id: number) => void;
  readonly onKeyDown: (event: KeyboardEvent<SVGRectElement>) => void;
}

export function Strip({ frame, model, derived, stores, cursor, chain, picked, valueText, onPick, onScrub, onKeyDown }: StripProps) {
  const [pan, setPan] = useState(0);
  const [near, setNear] = useState<number | null>(null);
  const hit = useRef<SVGRectElement>(null);
  const held = useRef<{ readonly id: number | null; moved: boolean } | null>(null);
  const room = frame.width - frame.laneX - frame.pad;
  const head = model.xs[cursor] ?? 0;
  const top = frame.stripTop + (frame.tall ? 6 : 3);
  const barH = frame.tall ? 9 : 6;

  useLayoutEffect(() => {
    if (held.current) return;
    setPan((last) => nextPan(cursor < 0 ? 0 : last, head, room));
  }, [cursor, head, room]);

  const middle = (lane: number): number => top + lane * frame.lane + (frame.tall ? 19 : frame.lane / 2 - 2);
  const waitAt = (lane: number, level: number): number => middle(lane) + barH / 2 + (frame.tall ? 3.5 + level * 3 : 2 + level * 2);
  const isOff = (id: number): boolean => chain !== null && !chain.has(id);
  const classFor = (name: string, id: number, failed = false): string =>
    [name, failed ? "is-failed" : "", isOff(id) ? "is-off" : "", id === picked ? "is-picked" : "", id === near ? "is-near" : ""].filter(Boolean).join(" ");

  function under(event: PointerEvent<SVGRectElement>): number | null {
    const box = event.currentTarget.ownerSVGElement?.getBoundingClientRect();
    if (!box) return null;
    return nearest(model, derived, stores, event.clientX - box.left - frame.laneX + pan, (event.clientY - box.top - middle(0)) / frame.lane);
  }

  function press(event: PointerEvent<SVGRectElement>): void {
    if (event.button !== 0) return;
    event.preventDefault();
    hit.current?.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    held.current = { id: under(event), moved: false };
  }

  function drag(event: PointerEvent<SVGRectElement>): void {
    const id = under(event);
    if (event.pointerType === "mouse") setNear(id);
    const press = held.current;
    if (!press || id === null || (!press.moved && id === press.id)) return;
    press.moved = true;
    onScrub(id);
  }

  function release(): void {
    const press = held.current;
    held.current = null;
    if (press && !press.moved && press.id !== null) onPick(press.id);
  }

  return (
    <g className="tl-strip">
      <rect className="tl-strip-back" x={0} y={frame.stripTop} width={frame.width} height={frame.height - frame.stripTop} />
      {stores.map((store, lane) => (
        <g key={store} className={`s-${store}`} aria-hidden="true">
          <text className="tl-name" x={frame.pad} y={middle(lane) + 4}>
            {store}
          </text>
          <line className="tl-lane" x1={frame.laneX} x2={frame.width - frame.pad} y1={middle(lane)} y2={middle(lane)} />
        </g>
      ))}
      <svg x={frame.laneX - 4} y={frame.stripTop} width={room + 8} height={frame.height - frame.stripTop} aria-hidden="true">
        <g className="tl-pan" style={{ transform: `translate(${4 - pan}px, ${-frame.stripTop}px)` }}>
          {model.wires.map((wire) => {
            const y0 = middle(wire.fromLane);
            const y1 = waitAt(wire.toLane, wire.level);
            const bend = Math.max(wire.to - wire.at, 5);
            return <path key={wire.id} className={classFor("tl-wire", wire.id)} d={`M ${wire.at} ${y0} C ${wire.at + bend} ${y0} ${wire.to - bend * 0.4} ${y1} ${wire.to} ${y1}`} />;
          })}
          {model.runs.map((run) => {
            const y = middle(run.lane);
            const low = waitAt(run.lane, run.level);
            const started = run.started ?? model.xs.at(-1) ?? run.queued;
            const end = run.settled ?? model.xs.at(-1) ?? started;
            return (
              <g key={run.id} className={`s-${stores[run.lane]} ${classFor("tl-run", run.id, run.failed)}`}>
                <path className="tl-wait" d={`M ${run.queued} ${low} H ${started + 0.5} V ${run.started === null ? low : y + barH / 2}`} />
                {run.started !== null && <rect x={started} y={y - barH / 2} width={Math.max(end - started, 2)} height={barH} />}
                {run.failed && <path className="tl-cross" d={`M ${end - 3} ${y - 3} l 6 6 m 0 -6 l -6 6`} />}
                {frame.tall && run.named && (
                  <text x={started} y={y - 8}>
                    {run.name}
                  </text>
                )}
              </g>
            );
          })}
          {model.changes.map((mark) => (
            <path key={mark.id} className={`s-${stores[mark.lane]} ${classFor("tl-change", mark.id)}`} d={`M ${mark.at} ${middle(mark.lane) - barH / 2} v ${barH}`} />
          ))}
          {model.events.map((mark) => (
            <path key={mark.id} className={classFor("tl-mark", mark.id, mark.failed)} d={`M ${mark.at} ${middle(mark.lane) - 4} l 4 4 l -4 4 l -4 -4 Z`} />
          ))}
          <g className="tl-head" style={{ transform: `translate(${head}px, 0)` }}>
            <g className={chain ? "tl-later is-seen" : "tl-later"}>
              <rect x={cursor < 0 ? -8 : 4.5} y={frame.stripTop + 1} width={FAR} height={frame.height - frame.stripTop - 2} />
              {stores.map((store, lane) => (
                <line key={store} className="tl-lane" x1={cursor < 0 ? -8 : 4.5} x2={FAR} y1={middle(lane)} y2={middle(lane)} />
              ))}
            </g>
            {cursor >= 0 && <line className="tl-hand" y1={frame.stripTop + 3} y2={frame.height - 3} />}
          </g>
        </g>
      </svg>
      <rect
        ref={hit}
        className="tl-strip-hit"
        role="slider"
        tabIndex={0}
        aria-label="Timeline"
        aria-valuemin={0}
        aria-valuemax={derived.rows.length}
        aria-valuenow={derived.rows.filter((row) => row.index <= cursor).length}
        aria-valuetext={valueText}
        onKeyDown={onKeyDown}
        onPointerDown={press}
        onPointerMove={drag}
        onPointerUp={release}
        onPointerCancel={release}
        onPointerLeave={() => setNear(null)}
        x={1}
        y={frame.stripTop + 0.5}
        width={frame.width - 2}
        height={frame.height - frame.stripTop - 1.5}
      />
    </g>
  );
}
