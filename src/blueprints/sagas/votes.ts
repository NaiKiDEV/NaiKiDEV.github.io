import { Ink } from "../kit/ink";
import type { CellFill, CellTone, DrawPart } from "../kit/types";
import type { Vote } from "./world";

export interface VotesState {
  readonly votes: readonly { readonly key: string; readonly name: string; readonly vote: Vote | "none" }[];
}

const SIZE = 12;
const TITLE = 16;
const PITCH = 20;

type Look = readonly [CellFill, CellTone, string];

const PREPARE: Readonly<Record<Vote | "none", Look>> = {
  none: ["empty", "muted", "not asked"],
  open: ["dash", "write", "changes open"],
  prepared: ["full", "write", "prepared"],
  committed: ["full", "write", "prepared"],
  "rolled back": ["cross", "fail", "rolled back"],
};

const COMMIT: Readonly<Record<Vote | "none", Look>> = {
  none: ["empty", "muted", "commit"],
  open: ["empty", "muted", "commit"],
  prepared: ["dash", "write", "waits for commit"],
  committed: ["full", "ok", "committed"],
  "rolled back": ["empty", "muted", "no commit"],
};

export function votes(state: VotesState): DrawPart {
  return { kind: "draw", id: "votes", h: TITLE + 2 * PITCH, state, draw: (host, w, _h, before) => draw(host, w, state, before as VotesState | undefined) };
}

function draw(host: SVGGElement, w: number, state: VotesState, before: VotesState | undefined): void {
  const ink = new Ink(host, before !== undefined);
  const col = w / state.votes.length;
  state.votes.forEach(({ key, name, vote }, i) => {
    const x = Math.round(i * col);
    const old = before?.votes[i]?.vote;
    ink.text(`t${key}`, x, 10, name, { title: true });
    [PREPARE[vote], COMMIT[vote]].forEach(([fill, tone, text], phase) => {
      const y = TITLE + phase * PITCH;
      const was = old && (phase === 0 ? PREPARE : COMMIT)[old][2];
      ink.square(`s${key}${phase}`, x, y + 2, SIZE, SIZE, fill, tone);
      ink.text(`n${key}${phase}`, x + SIZE + 6, y + 12, text, { tone: tone === "muted" ? "muted" : tone === "write" ? "strong" : tone });
      if (was && was !== text) ink.arrive(`n${key}${phase}`, -6, 0);
    });
  });
  ink.done();
}
