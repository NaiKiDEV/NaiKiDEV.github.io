import { Ink } from "../kit/ink";
import type { CellFill, CellTone, DrawPart } from "../kit/types";
import { clock } from "./model";
import type { LocalTx, TxState } from "./world";

export interface LedgerState {
  readonly title: string;
  readonly rows: readonly LocalTx[];
  readonly slots: number;
}

const TITLE = 16;
const PITCH = 19;
const SIZE = 10;
const TEXT = 55;
const CHAR = 6.62;

const FILLS: Readonly<Record<TxState, CellFill>> = { open: "dash", committed: "full", "rolled back": "cross" };

function toneOf(row: LocalTx): CellTone {
  if (row.state === "rolled back") return "fail";
  if (row.failed) return "fail";
  return row.undoes ? "read" : "write";
}

export function ledger(state: LedgerState): DrawPart {
  return { kind: "draw", id: "ledger", h: TITLE + state.slots * PITCH, state, draw: (host, w, _h, before) => draw(host, w, state, before as LedgerState | undefined) };
}

function draw(host: SVGGElement, w: number, state: LedgerState, before: LedgerState | undefined): void {
  const ink = new Ink(host, before !== undefined);
  const middle = (i: number): number => TITLE + i * PITCH + PITCH / 2;
  ink.text("title", 0, 10, state.title, { title: true });
  for (let i = 0; i < state.slots; i++) ink.line(`slot${i}`, `M0 ${TITLE + (i + 1) * PITCH - 0.5}H${w}`, { faint: true });
  state.rows.forEach((row, i) => {
    const y = middle(i);
    const old = before?.rows.find((r) => r.key === row.key);
    const tone = toneOf(row);
    const gone = row.state === "rolled back";
    ink.wash(`w${row.key}`, -3, y - PITCH / 2, w + 6, PITCH - 1, before !== undefined && (old?.state !== row.state || old.text !== row.text), tone);
    ink.square(`s${row.key}`, 0, y - SIZE / 2, SIZE, SIZE, FILLS[row.state], tone);
    ink.text(`t${row.key}`, 16, y + 4, clock(row.at), { tone: "muted" });
    ink.text(`n${row.key}`, TEXT, y + 4, row.text, { tone: gone ? "muted" : row.undoes || row.failed ? tone : "strong" });
    if (gone) {
      ink.line(`x${row.key}`, `M${TEXT - 2} ${y + 0.5}h${row.text.length * CHAR + 4}`, { tone: "fail" });
      if (old && old.state !== row.state) ink.trace(`x${row.key}`);
    }
    if (before && !old) for (const part of ["s", "t", "n"]) ink.arrive(`${part}${row.key}`, 0, -6);
    const target = state.rows.findIndex((r) => r.key === row.undoes);
    if (target < 0) return;
    const up = middle(target);
    ink.line(`u${row.key}`, `M${w - 7} ${y}H${w}V${up}H${w - 7}`, { tone: "read", width: 1.4 });
    ink.line(`h${row.key}`, `M${w - 4} ${up - 3.5}L${w - 8} ${up}l4 3.5`, { tone: "read", width: 1.4 });
    if (before && !old) ink.trace(`u${row.key}`);
  });
  ink.done();
}
