import type { BlueprintRuntime, RunContext, Tone } from "../kit/types";
import { arrows, labelOf, variants } from "./layout";
import {
  ComposedOrder,
  LIMIT,
  MEMBER_PERCENT,
  MemberPrice,
  MemberPricing,
  OnlineMemberOrder,
  OnlineOrder,
  Order,
  SeatLimit,
  SeatLimitRule,
  StandardPricing,
  type Pricing,
  type SeatRule,
} from "./model";
import { Scene, builds, type Variant } from "./scene";
import { Refused, Trace, chainOf, dispatch, money, pieceOf, seatText, walk, type Sellable, type Step } from "./trace";
import { view } from "./view";

const VARIANTS: readonly Variant[] = ["inherit", "wrap", "parts"];
const scenes = new Map<Variant, Scene>(VARIANTS.map((v) => [v, new Scene(v)]));

const MS = 260;
const BUILD_MS = 240;

interface Setup {
  readonly member: boolean;
  readonly oneStep: boolean;
  readonly id: number;
}

function built(t: Trace, ...pieces: readonly string[]): void {
  t.do((s) => {
    for (const piece of pieces) s.built.add(piece);
  });
  t.wait(BUILD_MS);
}

function hold(v: Variant, t: Trace, o: Sellable): void {
  const { id } = o;
  const chain = v === "inherit" ? chainOf(o) : [pieceOf(o)];
  const as = labelOf(v, chain[0]!);
  t.do((s) => {
    s.refs.push({ id, chain, as, seats: 0, total: "", note: "", old: false });
  });
}

function build(v: Variant, t: Trace, s: Setup): Sellable {
  const order = assemble(v, t, s);
  hold(v, t, order);
  return order;
}

function assemble(v: Variant, t: Trace, s: Setup): Sellable {
  t.do((scene) => {
    scene.oneStep = s.oneStep;
    scene.runs(builds(v, s.member));
  });
  if (v === "inherit") {
    const order = s.member ? new OnlineMemberOrder(s.id, t, s.oneStep) : new OnlineOrder(s.id, t, s.oneStep);
    built(t, ...chainOf(order));
    return order;
  }
  if (v === "wrap") {
    const order = new Order(s.id, t, s.oneStep);
    built(t, "order");
    const limited = new SeatLimit(order, t);
    built(t, "online");
    if (!s.member) return limited;
    const priced = new MemberPrice(limited, t);
    built(t, "member");
    return priced;
  }
  const rule: SeatRule = new SeatLimitRule(LIMIT);
  built(t, pieceOf(rule));
  const pricing: Pricing = s.member ? new MemberPricing(MEMBER_PERCENT) : new StandardPricing();
  built(t, pieceOf(pricing));
  const order = new ComposedOrder(s.id, [rule], pricing, t, s.oneStep);
  t.do((scene) => {
    scene.rule = pieceOf(rule);
    scene.pricing = pieceOf(pricing);
  });
  built(t, "order");
  return order;
}

function settle(t: Trace, change: (ref: NonNullable<Scene["current"]>) => void): void {
  t.do((s) => {
    const ref = s.current;
    if (ref) change(ref);
  });
}

function add(v: Variant, t: Trace, o: Sellable, seats: readonly string[], text = `add ${seatText(seats)}`): boolean {
  const entry = pieceOf(o);
  t.do((s) => s.ask(seats));
  if (v === "inherit") dispatch(t, o, "checkout", "addAll", text);
  else t.hop("checkout", entry, text);
  try {
    o.addAll(seats);
    const count = o.seats.length;
    settle(t, (ref) => void (ref.seats = count));
    return true;
  } catch (e) {
    if (!(e instanceof Refused)) throw e;
    t.hop(entry, "checkout", e.message, "fail", e.short);
    const count = o.seats.length;
    settle(t, (ref) => Object.assign(ref, { seats: count, note: e.short, tone: "fail" }));
    return false;
  }
}

function total(v: Variant, t: Trace, o: Sellable): number {
  if (v === "inherit") {
    const at = dispatch(t, o, "checkout", "total", "total", "read");
    const value = o.total();
    walk(t, o, at, "checkout", { text: money(value), tone: "ok" });
    return value;
  }
  const entry = pieceOf(o);
  t.hop("checkout", entry, "total", "read");
  const value = o.total();
  t.hop(entry, "checkout", money(value), "ok");
  return value;
}

function done(t: Trace, value: number, tone: Tone = "ok", note = ""): void {
  settle(t, (ref) => Object.assign(ref, { total: money(value), tone, note }));
}

const SEATS4 = ["B7", "B8", "B9", "B10"];
const SEATS8 = ["C1", "C2", "C3", "C4", "C5", "C6", "C7", "C8"];

function four(v: Variant): Step[] {
  const t = new Trace();
  const o = build(v, t, { member: true, oneStep: false, id: 1041 });
  if (add(v, t, o, SEATS4)) done(t, total(v, t, o));
  return t.steps;
}

function eight(v: Variant, oneStep: boolean): Step[] {
  const t = new Trace();
  const o = build(v, t, { member: false, oneStep, id: 1041 });
  if (!add(v, t, o, SEATS8)) return t.steps;
  const over = o.seats.length > LIMIT;
  done(t, total(v, t, o), over ? "fail" : "ok");
  return t.steps;
}

function join(v: Variant): Step[] {
  const t = new Trace();
  const guest = t.quietly(() => {
    const order = build(v, t, { member: false, oneStep: false, id: 1041 });
    add(v, t, order, SEATS4);
    done(t, order.total());
    t.do((s) => {
      s.ran.clear();
      s.check = null;
      s.priced = null;
    });
    return order;
  });
  t.wait(400);
  t.do((s) => s.joins());
  t.wait(300);

  if (v === "inherit") {
    const next = new OnlineMemberOrder(guest.id + 1, t);
    t.do((s) => {
      s.current!.old = true;
      s.built.clear();
      s.slots = [];
    });
    built(t, ...chainOf(next));
    hold(v, t, next);
    if (!add(v, t, next, guest.seats, `add ${seatText(guest.seats)} again`)) return t.steps;
    done(t, total(v, t, next));
    t.do((s) => void (s.refs[0]!.note = "dropped"));
    return t.steps;
  }

  if (v === "wrap") {
    const wrapped = new MemberPrice(guest, t);
    t.hop("checkout", "member", `wrap order ${guest.id} in Member price`, "write", `wrap order ${guest.id}`);
    built(t, "member");
    settle(t, (ref) => {
      ref.old = true;
    });
    hold(v, t, wrapped);
    settle(t, (ref) => void (ref.seats = wrapped.seats.length));
    done(t, total(v, t, wrapped));
    t.do((s) => void (s.refs[0]!.note = "replaced"));
    return t.steps;
  }

  const order = guest as ComposedOrder;
  const pricing = new MemberPricing(MEMBER_PERCENT);
  t.do((s) => {
    s.built.delete("standard");
    s.built.add("member");
  });
  t.hop("checkout", "order", "use Member price", "write", "use(Member price)");
  order.use(pricing);
  t.wait(500);
  done(t, total(v, t, order));
  return t.steps;
}

function arrowsOf(variant: string): Map<string, string> {
  const shown = variants.find((x) => x.id === variant)?.arrows ?? [];
  return new Map(arrows.filter((a) => a.kind === "depends" && shown.includes(a.id)).map((a) => [`${a.from}>${a.to}`, a.id]));
}

async function replay(ctx: RunContext, scene: Scene, steps: readonly Step[]): Promise<void> {
  const byEnds = arrowsOf(ctx.variant);
  for (const s of steps) {
    if (s.kind === "do") s.change(scene);
    else if (s.kind === "wait") await ctx.wait(s.ms);
    else {
      const forward = byEnds.get(`${s.from}>${s.to}`);
      const id = forward ?? byEnds.get(`${s.to}>${s.from}`);
      if (!id) throw new Error(`No arrow between ${s.from} and ${s.to} in ${ctx.variant}`);
      await ctx.hop(id, s.text, { back: !forward, tone: s.tone, ms: MS, carry: s.carry });
    }
  }
}

function scenario(make: (v: Variant) => Step[]) {
  return async (ctx: RunContext): Promise<void> => {
    const v = ctx.variant as Variant;
    const scene = new Scene(v);
    scenes.set(v, scene);
    await replay(ctx, scene, make(v));
  };
}

export const runtime: BlueprintRuntime = {
  scenarios: {
    four: scenario(four),
    eight: scenario((v) => eight(v, false)),
    change: scenario((v) => eight(v, true)),
    join: scenario(join),
  },
  view: (variant) => view(scenes.get(variant as Variant) ?? new Scene(variant as Variant)),
};
