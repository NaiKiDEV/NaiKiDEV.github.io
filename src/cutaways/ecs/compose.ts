import { contents } from "./buffer-view.ts";
import { indexOf, type Entity } from "./entity.ts";
import type { Paint, Shown } from "./paint.ts";
import type { Player } from "./player.ts";
import type { Runner } from "./schedule.ts";

export interface Following {
  readonly kept: Entity | null;
  readonly lost: { readonly x: number; readonly y: number } | null;
  readonly hovered: Entity | null;
  readonly focus: string | null;
  readonly tokens: ReadonlySet<string>;
}

function shownOf(player: Player, f: Following, now: number): Shown | null {
  const { runner } = player;
  const live = player.shown(now);
  const token = [...f.tokens].find((t) => t.startsWith("s:"))?.slice(2) ?? null;
  const wanted = token ?? (player.running ? null : f.focus);
  if (!live?.running && wanted) {
    const system = runner.all.find((s) => s.name === wanted);
    const ran = system && runner.ran.get(system.name);
    if (system && ran) return { system, ran, rows: ran.rows, running: false };
  }
  if (live) {
    const ran = runner.ran.get(live.system.name);
    if (ran) return { system: live.system, ran, rows: live.rows, running: live.running };
  }
  if (!player.running && runner.last?.kind === "system") {
    const ran = runner.ran.get(runner.last.system.name);
    if (ran) return { system: runner.last.system, ran, rows: ran.rows, running: false };
  }
  return null;
}

export function targetsOf(runner: Runner): Set<Entity> {
  return new Set([...runner.buffers.keys()].flatMap((name) => contents(runner, name).map((c) => c.recorded.command.entity)));
}

export function paintOf(player: Player, f: Following, now: number, narrow: boolean): Paint {
  const { runner } = player;
  const { world } = runner;
  const { kept, hovered } = f;
  const alive = kept !== null && world.alive(kept);
  const current = kept !== null && !alive ? world.entities.current(indexOf(kept)) : null;
  const types = new Set<number>();
  for (const t of f.tokens) {
    const type = t.startsWith("c:") ? world.types.find((x) => x.name === t.slice(2)) : undefined;
    if (type) types.add(type.id);
  }
  return {
    runner,
    now,
    selected: alive ? kept : null,
    kept,
    lost: kept !== null && !alive ? f.lost : null,
    occupant: current !== null && world.alive(current) ? current : null,
    hovered: hovered !== null && world.alive(hovered) ? hovered : null,
    types,
    tokens: f.tokens,
    targets: f.tokens.has("commands") || f.tokens.has("sync") ? targetsOf(runner) : null,
    shown: shownOf(player, f, now),
    active: player.active(now),
    fast: player.fast,
    narrow,
  };
}
