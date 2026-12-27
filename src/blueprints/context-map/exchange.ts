import { Ink } from "../kit/ink";
import type { CellTone, DrawPart } from "../kit/types";

export interface Side {
  readonly key: string;
  readonly text: string;
  readonly tone?: CellTone;
}

export interface Link {
  readonly from: string;
  readonly to: string;
  readonly broken?: boolean;
}

export interface ExchangeState {
  readonly id: string;
  readonly titles: readonly [string, string];
  readonly left: readonly Side[];
  readonly right: readonly Side[];
  readonly links: readonly Link[];
  readonly out: boolean;
}

const PITCH = 20;
const TOP = 16;
const CHAR = 6.62;

export function exchange(state: ExchangeState): DrawPart {
  const h = TOP + Math.max(state.left.length, state.right.length) * PITCH;
  return { kind: "draw", id: "exchange", h, state, draw: (host, w, height, before) => draw(host, w, height, state, before as ExchangeState | undefined) };
}

function draw(host: SVGGElement, w: number, h: number, state: ExchangeState, before: ExchangeState | undefined): void {
  const ink = new Ink(host, before !== undefined);
  const fresh = before !== undefined && (before.id !== state.id || before.out !== state.out);
  ink.text("lt", 0, 10, state.titles[0], { title: true });
  ink.text("rt", w, 10, state.titles[1], { title: true, end: true });
  const place = (side: readonly Side[]): Map<string, { y: number; edge: number }> => {
    const pitch = (h - TOP) / side.length;
    return new Map(side.map((s, i) => [s.key, { y: TOP + pitch * (i + 0.5), edge: s.text.length * CHAR + 7 }]));
  };
  const left = place(state.left);
  const right = place(state.right);
  for (const s of state.left) {
    const old = before?.left.find((x) => x.key === s.key);
    ink.text(`a${s.key}`, 0, left.get(s.key)!.y + 4, s.text, { tone: s.tone ?? "strong" });
    if (fresh || (before && old?.text !== s.text)) ink.arrive(`a${s.key}`, state.out ? 14 : -14, 0);
  }
  for (const s of state.right) {
    const old = before?.right.find((x) => x.key === s.key);
    ink.text(`b${s.key}`, w, right.get(s.key)!.y + 4, s.text, { tone: s.tone ?? "strong", end: true });
    if (fresh || (before && old?.text !== s.text)) ink.arrive(`b${s.key}`, state.out ? 14 : -14, 0);
  }
  for (const link of state.links) {
    const a = left.get(link.from)!;
    const b = right.get(link.to)!;
    const x0 = a.edge;
    const x1 = w - b.edge;
    const key = `${link.from}-${link.to}`;
    const middle = (x0 + x1) / 2;
    if (link.broken) {
      ink.line(`l${key}`, `M${x0} ${a.y}H${middle - 7}`, { tone: "fail" });
      ink.line(`x${key}`, `M${middle - 4} ${a.y - 4}l8 8M${middle + 4} ${a.y - 4}l-8 8`, { tone: "fail", width: 1.6 });
      if (fresh) ink.arrive(`x${key}`, -10, 0);
    } else {
      ink.line(`l${key}`, a.y === b.y ? `M${x0} ${a.y}H${x1}` : `M${x0} ${a.y}C${middle} ${a.y} ${middle} ${b.y} ${x1} ${b.y}`, { tone: "read" });
      ink.line(`h${key}`, state.out ? `M${x0 + 5} ${a.y - 3.5}L${x0} ${a.y}l5 3.5` : `M${x1 - 5} ${b.y - 3.5}L${x1} ${b.y}l-5 3.5`, { tone: "read" });
    }
    if (fresh) ink.trace(`l${key}`);
  }
  ink.done();
}
