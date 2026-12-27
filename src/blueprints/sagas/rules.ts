import { Ink } from "../kit/ink";
import type { DrawPart } from "../kit/types";
import type { Context, Trigger } from "./world";

export interface Rule {
  readonly when: Trigger;
  readonly then: string;
}

export const RULES: Readonly<Record<Context, readonly Rule[]>> = {
  sales: [
    { when: "tickets issued", then: "confirm the order" },
    { when: "payment declined", then: "cancel the order" },
    { when: "deadline", then: "expire the order" },
  ],
  payments: [
    { when: "order placed", then: "charge the card" },
    { when: "order expired", then: "refund any charge" },
  ],
  entry: [
    { when: "order placed", then: "note the seats" },
    { when: "payment captured", then: "issue the tickets" },
  ],
};

export const subscribers = (event: Trigger): Context[] => (Object.keys(RULES) as Context[]).filter((c) => RULES[c].some((r) => r.when === event));

export interface RulesState {
  readonly rules: readonly (Rule & { readonly fired: boolean })[];
}

const TITLE = 16;
const PITCH = 32;
const SIZE = 10;

export function rules(context: Context, fired: ReadonlySet<string>): DrawPart {
  const state: RulesState = { rules: RULES[context].map((r) => ({ ...r, fired: fired.has(`${context}: ${r.when}`) })) };
  return { kind: "draw", id: "rules", h: TITLE + state.rules.length * PITCH - 4, state, draw: (host, w, _h, before) => draw(host, w, state, before as RulesState | undefined) };
}

function draw(host: SVGGElement, w: number, state: RulesState, before: RulesState | undefined): void {
  const ink = new Ink(host, before !== undefined);
  ink.text("title", 0, 10, "What comes next", { title: true });
  state.rules.forEach((rule, i) => {
    const y = TITLE + i * PITCH;
    const lit = rule.fired && before?.rules[i]?.fired === false;
    ink.wash(`w${i}`, -3, y, w + 6, PITCH - 3, lit, "event");
    ink.square(`s${i}`, 0, y + 3, SIZE, SIZE, rule.fired ? "full" : "empty", rule.fired ? "event" : "muted");
    ink.text(`a${i}`, 16, y + 12, `when ${rule.when}`, { tone: rule.fired ? "event" : "muted" });
    ink.line(`l${i}`, `M5 ${y + 16}v5.5H12`, { tone: rule.fired ? "event" : undefined });
    ink.text(`b${i}`, 16, y + 25, rule.then, { tone: rule.fired ? "strong" : "muted" });
  });
  ink.done();
}
