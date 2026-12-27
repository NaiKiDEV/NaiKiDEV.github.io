import type { Recorded } from "./commands.ts";
import type { Effect } from "./effects.ts";
import { indexOf, type Entity } from "./entity.ts";
import { Flights, type Paint, type Point, type View } from "./paint.ts";
import { clamp, easeInOut, type Pen, type Rect } from "./pen.ts";
import { INPUT, type OpenSync, type Runner } from "./schedule.ts";
import { passed } from "./walk.ts";

type State = "waiting" | "applied" | "gone";

interface Token extends Recorded {
  readonly state: State;
  readonly at: Point;
}

interface Lane {
  readonly name: string;
  readonly y: number;
  readonly tokens: Token[];
}

export function lanesOf(runner: Runner): { step: number; last: boolean; names: string[] }[] {
  return runner.plan.steps.flatMap((s, step) => (s.kind === "sync" ? [{ step, last: s.last, names: s.last ? [INPUT, ...s.applies] : [...s.applies] }] : []));
}

export function contents(runner: Runner, name: string): { recorded: Recorded; state: State }[] {
  const waiting = (runner.buffers.get(name)?.list ?? []).map((command, i) => ({ recorded: { system: name, command, by: runner.buffers.get(name)!.by[i] ?? null }, state: "waiting" as const }));
  if (waiting.length) return waiting;
  const from = (open: OpenSync): { recorded: Recorded; state: State }[] =>
    open.queue.flatMap((recorded, i) => (recorded.system === name ? [{ recorded, state: i >= open.at ? ("waiting" as const) : open.gone.has(i) ? ("gone" as const) : ("applied" as const) }] : []));
  if (runner.syncing) {
    const now = from(runner.syncing);
    if (now.length) return now;
  }
  return runner.lastSync ? from(runner.lastSync) : [];
}

export class BufferView implements View {
  rect: Rect = { x: 0, y: 0, w: 1, h: 1 };
  origin: (r: Recorded) => Point | null = () => null;
  private lanes: Lane[] = [];
  private readonly arrivals = new Flights<Recorded["command"]>();
  private readonly known = new WeakSet<object>();
  private latest: { recorded: Recorded; start: number } | null = null;

  spot(r: Recorded): Point | null {
    for (const lane of this.lanes) for (const t of lane.tokens) if (t.command === r.command) return t.at;
    return null;
  }

  effect(_: Paint, e: Effect, at: number): void {
    this.latest = { recorded: e, start: at };
  }

  busy(now: number): boolean {
    return this.arrivals.busy(now) || (this.latest !== null && now < this.latest.start + 500);
  }

  settle(): void {
    this.arrivals.clear();
    this.latest = null;
  }

  draw(pen: Pen, p: Paint): void {
    const { rect } = this;
    const groups = lanesOf(p.runner);
    const count = groups.reduce((n, g) => n + g.names.length, 0);
    const label = p.narrow ? 46 : 76;
    const head = 20;
    const laneH = Math.min(38, (rect.h - groups.length * head) / Math.max(1, count));
    const world = p.runner.world;
    this.lanes = [];
    let y = rect.y;
    for (const g of groups) {
      const lanes = g.names.map((name) => ({ name, items: contents(p.runner, name) }));
      const open = p.runner.syncing?.step === p.runner.plan.steps[g.step];
      const token = p.tokens.has("sync");
      pen.text(g.last ? "Applied at the end of the frame" : "Applied at the sync point", rect.x, y + 13, token ? "pick" : open ? "text" : "muted", 1, open || token ? "strong" : "sans");
      pen.line(rect.x, y + head - 1, rect.x + rect.w, y + head - 1, token ? "pick" : open ? "text" : "strong", 1, open ? 1.6 : 1);
      y += head;
      for (const lane of lanes) {
        const mid = y + laneH / 2;
        const pitch = Math.min(p.narrow ? 25 : 32, (rect.w - label - 4) / Math.max(1, lane.items.length));
        const tall = laneH >= 26;
        const shown = p.shown?.system.name === lane.name;
        const lit = shown || p.tokens.has("commands");
        pen.text(lane.name, rect.x, mid + 4, p.tokens.has("commands") ? "pick" : lit ? "text" : lane.items.length ? "text" : "muted", 1, lit ? "strong" : "sans");
        pen.line(rect.x + label, y + laneH - 0.5, rect.x + rect.w, y + laneH - 0.5, "line");
        const tokens: Token[] = [];
        lane.items.forEach(({ recorded, state }, i) => {
          const x = rect.x + label + (i + 0.5) * pitch;
          const at = { x, y: tall ? mid - 5 : mid };
          tokens.push({ ...recorded, state, at });
          if (shown && p.shown!.running && state === "waiting") {
            const due = recorded.by === null ? p.shown!.rows >= p.shown!.ran.rows - 0.5 : passed(world, p.shown!.ran.walks, recorded.by, p.shown!.rows);
            if (!due) return;
            if (!this.known.has(recorded.command)) {
              const from = this.origin(recorded);
              if (from) this.arrivals.send(recorded.command, from, p.now, 360);
            }
          }
          this.known.add(recorded.command);
          this.token(pen, p, recorded, state, at, tall && pitch >= 23, tall);
        });
        if (tokens.some((t) => t.state === "gone")) pen.text("target gone", rect.x + label + tokens.length * pitch + 5, tokens[0]!.at.y + 5, "clash");
        this.lanes.push({ name: lane.name, y, tokens });
        y += laneH;
      }
    }
  }

  private token(pen: Pen, p: Paint, r: Recorded, state: State, home: Point, numbers: boolean, tall: boolean): void {
    const f = this.arrivals.at(r.command, p.now);
    const k = f ? easeInOut(f.t) : 1;
    const x = f ? f.from.x + (home.x - f.from.x) * k : home.x;
    const y = f ? f.from.y + (home.y - f.from.y) * k : home.y;
    const mine = r.command.entity === p.kept;
    const fresh = this.latest?.recorded.command === r.command ? 1 - clamp((p.now - this.latest.start) / 500) : 0;
    const ink = mine ? "pick" : "text";
    const a = state === "waiting" ? 1 : 0.38;
    if (fresh > 0) pen.fill(home.x - 9, home.y - 9, 18, 18, ink, 0.4 * fresh);
    if (mine) pen.box(x - 8.5, y - 8.5, 17, 17, "pick", state === "waiting" ? 1 : 0.7, 1.4);
    pen.command(r.command.kind, x, y, ink, state === "gone" ? 0.9 : a);
    if (state === "gone") pen.line(home.x - 11, home.y + 9, home.x + 11, home.y - 9, "clash", 1, 1.8);
    if ((numbers || (mine && tall)) && k > 0.95) pen.text(String(indexOf(r.command.entity)), home.x, home.y + 18, mine ? "pick" : "muted", state === "waiting" || mine ? 1 : 0.75, "mono", "center");
  }

  private hit(x: number, y: number): Token | null {
    for (const lane of this.lanes) for (const t of lane.tokens) if (Math.abs(t.at.x - x) < 13 && y > t.at.y - 12 && y < t.at.y + 23) return t;
    return null;
  }

  pick(_: Paint, x: number, y: number): Entity | null {
    return this.hit(x, y)?.command.entity ?? null;
  }

  describe(_: Paint, x: number, y: number): string {
    const t = this.hit(x, y);
    if (!t) return "";
    const c = t.command;
    const what = c.kind === "spawn" ? `spawn with ${c.parts.map(([type]) => type.name).join(", ")}` : c.kind === "despawn" ? "despawn" : `${c.kind} ${c.type.name}`;
    const state = t.state === "waiting" ? "waiting" : t.state === "gone" ? "skipped, target gone" : "applied";
    return `${t.system}: ${what}, index ${indexOf(c.entity)}, ${state}`;
  }
}
