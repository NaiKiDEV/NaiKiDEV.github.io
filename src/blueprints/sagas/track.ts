import { Ink } from "../kit/ink";
import type { CellFill, CellTone, DrawPart } from "../kit/types";
import type { StepState } from "./world";

export type UndoState = "none" | "ready" | "sent" | "done";

export interface TrackStep {
  readonly key: string;
  readonly text: string;
  readonly note: string;
  readonly state: StepState;
  readonly undo?: { readonly text: string; readonly note: string; readonly state: UndoState };
}

export interface TrackState {
  readonly steps: readonly TrackStep[];
  readonly turn: number | null;
}

const SIZE = 12;
const TOP = 16;
const UNDO = 58;
const RAIL = SIZE / 2;

const STEP: Readonly<Record<StepState, readonly [CellFill, CellTone]>> = {
  later: ["empty", "muted"],
  sent: ["half", "write"],
  done: ["full", "write"],
  failed: ["cross", "fail"],
  undone: ["cross", "muted"],
};

const BACK: Readonly<Record<UndoState, readonly [CellFill, CellTone]>> = {
  none: ["empty", "muted"],
  ready: ["empty", "read"],
  sent: ["half", "read"],
  done: ["full", "read"],
};

export function track(state: TrackState): DrawPart {
  const undo = state.steps.some((s) => s.undo);
  return { kind: "draw", id: "track", h: TOP + (undo ? UNDO + 42 : 44), state, draw: (host, w, _h, before) => draw(host, w, state, before as TrackState | undefined) };
}

function draw(host: SVGGElement, w: number, state: TrackState, before: TrackState | undefined): void {
  const ink = new Ink(host, before !== undefined);
  const col = w / state.steps.length;
  const rail = TOP + RAIL;
  const back = TOP + UNDO + RAIL;
  ink.text("title", 0, 10, "What comes next", { title: true });
  state.steps.forEach((step, i) => {
    const x = Math.round(i * col);
    const old = before?.steps[i];
    const [fill, tone] = STEP[step.state];
    if (i > 0) {
      const from = Math.round((i - 1) * col) + SIZE + 4;
      const reached = step.state !== "later";
      ink.line(`r${step.key}`, `M${from} ${rail}H${x - 4}`, reached ? { tone: step.state === "undone" ? "muted" : "write", width: 2 } : {});
      ink.line(`a${step.key}`, `M${x - 9} ${rail - 4}L${x - 4} ${rail}l-5 4`, reached ? { tone: step.state === "undone" ? "muted" : "write", width: 2 } : {});
      if (reached && old?.state === "later") ink.trace(`r${step.key}`);
    }
    ink.square(`s${step.key}`, x, TOP, SIZE, SIZE, fill, tone);
    ink.text(`t${step.key}`, x + SIZE + 6, TOP + 27, step.text, { tone: step.state === "later" || step.state === "undone" ? "muted" : "strong" });
    ink.text(`n${step.key}`, x + SIZE + 6, TOP + 41, step.note, { tone });
    if (old && old.note !== step.note) ink.arrive(`n${step.key}`, -6, 0);
    if (!step.undo) return;
    const [undoFill, undoTone] = BACK[step.undo.state];
    const down = step.undo.state !== "none" && state.turn !== i + 1;
    const run = down && step.undo.state !== "ready";
    ink.line(`d${step.key}`, `M${x + RAIL} ${TOP + SIZE + 3}V${TOP + UNDO - 3}`, down ? { tone: "read", dash: run ? undefined : "2 3", width: run ? 2 : 1 } : { faint: true });
    if (run && old?.undo?.state !== step.undo.state) ink.trace(`d${step.key}`);
    ink.square(`b${step.key}`, x, TOP + UNDO, SIZE, SIZE, undoFill, undoTone);
    ink.text(`u${step.key}`, x + SIZE + 6, TOP + UNDO + 27, step.undo.text, { tone: step.undo.state === "none" ? "muted" : "strong" });
    ink.text(`v${step.key}`, x + SIZE + 6, TOP + UNDO + 41, step.undo.note, { tone: undoTone });
    if (old?.undo && old.undo.note !== step.undo.note) ink.arrive(`v${step.key}`, 6, 0);
  });
  if (state.turn !== null) {
    const from = Math.round(state.turn * col);
    const to = Math.round((state.turn - 1) * col) + SIZE + 4;
    ink.line("turn", `M${from + RAIL} ${TOP + SIZE + 3}v5H${from - 12}V${back}H${to}`, { tone: "read", width: 2 });
    ink.line("turnhead", `M${to + 5} ${back - 4}L${to} ${back}l5 4`, { tone: "read", width: 2 });
    if (before?.turn === null) ink.trace("turn");
  }
  ink.done();
}
