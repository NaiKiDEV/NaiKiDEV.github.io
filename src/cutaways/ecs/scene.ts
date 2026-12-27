import { defineComponents, type ComponentType, type Part } from "./component.ts";
import type { Command } from "./commands.ts";
import { generationOf, type Entity } from "./entity.ts";
import { Random } from "./random.ts";
import { Runner, type System } from "./schedule.ts";
import type { StorageKind } from "./storage.ts";
import { World } from "./world.ts";

export const C = defineComponents({
  Position: ["x", "y"],
  Velocity: ["x", "y"],
  Health: ["value"],
  Heading: ["angle"],
  Burning: ["left", "pulse"],
  Lifetime: ["left"],
  Hot: [],
  Emitter: ["cooldown", "angle", "spin"],
});

export const TYPES: readonly ComponentType[] = Object.values(C);

export const W = 640;
export const H = 360;
export const DT = 1 / 30;

const UNITS = 32;
const SPARK_EVERY = 1 / 30;
const SPARK_LIFE: readonly [number, number] = [2, 3];
const COOL_AT = 1.2;
export const IGNITE_RADIUS = 7;
export const BURN_FOR = 3;
const PULSE = 0.5;
const DAMAGE = 12;
const UNIT_SPEED = 22;

export type Gauge = { readonly kind: "bar" | "tick"; readonly low: number; readonly high: number };

const gauge = (kind: Gauge["kind"], low: number, high: number): Gauge => ({ kind, low, high });

export const GAUGES: ReadonlyMap<number, readonly Gauge[]> = new Map<number, readonly Gauge[]>([
  [C.Position.id, [gauge("tick", 0, W), gauge("tick", 0, H)]],
  [C.Velocity.id, [gauge("tick", -85, 85), gauge("tick", -85, 85)]],
  [C.Health.id, [gauge("bar", 0, 100)]],
  [C.Heading.id, [gauge("tick", 0, Math.PI * 2)]],
  [C.Burning.id, [gauge("bar", 0, BURN_FOR), gauge("tick", 0, PULSE)]],
  [C.Lifetime.id, [gauge("bar", 0, SPARK_LIFE[1])]],
  [C.Emitter.id, [gauge("tick", 0, SPARK_EVERY), gauge("tick", 0, Math.PI * 2), gauge("tick", -1.2, 1.2)]],
]);

const EMITTERS: readonly { x: number; y: number; angle: number; spin: number }[] = [
  { x: 170, y: 112, angle: 0.4, spin: 0.9 },
  { x: 478, y: 96, angle: 2.2, spin: -0.75 },
  { x: 342, y: 268, angle: 4.1, spin: 1.15 },
];

function wrap(a: number): number {
  const t = Math.PI * 2;
  return ((a % t) + t) % t;
}

function turnToward(from: number, to: number): number {
  let d = wrap(to - from);
  if (d > Math.PI) d -= Math.PI * 2;
  return d;
}

const emit: System = {
  name: "Emit",
  reads: [C.Position],
  writes: [C.Emitter],
  commands: true,
  run(ctx) {
    ctx.query({ all: [C.Emitter, C.Position] }, (row) => {
      let cooldown = row.get(C.Emitter, "cooldown") - ctx.dt;
      const angle = wrap(row.get(C.Emitter, "angle") + row.get(C.Emitter, "spin") * ctx.dt);
      const x = row.get(C.Position, "x");
      const y = row.get(C.Position, "y");
      while (cooldown <= 0) {
        const a = angle + ctx.random.range(-0.45, 0.45);
        const speed = ctx.random.range(45, 85);
        ctx.commands.spawn([
          [C.Position, { x, y }],
          [C.Velocity, { x: Math.cos(a) * speed, y: Math.sin(a) * speed }],
          [C.Lifetime, { left: ctx.random.range(SPARK_LIFE[0], SPARK_LIFE[1]) }],
          [C.Hot],
        ]);
        cooldown += SPARK_EVERY;
      }
      row.set(C.Emitter, "cooldown", cooldown);
      row.set(C.Emitter, "angle", angle);
    });
  },
};

const wander: System = {
  name: "Wander",
  reads: [C.Position],
  writes: [C.Heading, C.Velocity],
  run(ctx) {
    ctx.query({ all: [C.Heading, C.Velocity, C.Position] }, (row) => {
      const x = row.get(C.Position, "x");
      const y = row.get(C.Position, "y");
      let heading = row.get(C.Heading, "angle") + ctx.random.range(-1, 1) * 1.8 * ctx.dt;
      const margin = 44;
      if (x < margin || x > W - margin || y < margin || y > H - margin) {
        heading += turnToward(heading, Math.atan2(H / 2 - y, W / 2 - x)) * 2.4 * ctx.dt;
      }
      heading = wrap(heading);
      row.set(C.Heading, "angle", heading);
      row.set(C.Velocity, "x", Math.cos(heading) * UNIT_SPEED);
      row.set(C.Velocity, "y", Math.sin(heading) * UNIT_SPEED);
    });
  },
};

const move: System = {
  name: "Move",
  reads: [C.Velocity],
  writes: [C.Position],
  run(ctx) {
    ctx.query({ all: [C.Position, C.Velocity] }, (row) => {
      row.set(C.Position, "x", row.get(C.Position, "x") + row.get(C.Velocity, "x") * ctx.dt);
      row.set(C.Position, "y", row.get(C.Position, "y") + row.get(C.Velocity, "y") * ctx.dt);
    });
  },
};

const ignite: System = {
  name: "Ignite",
  reads: [C.Position],
  writes: [],
  commands: true,
  run(ctx) {
    const sparks: { entity: Entity; x: number; y: number; used: boolean }[] = [];
    ctx.query({ all: [C.Position, C.Hot] }, (row) => {
      sparks.push({ entity: row.entity, x: row.get(C.Position, "x"), y: row.get(C.Position, "y"), used: false });
    });
    if (!sparks.length) return;
    const r2 = IGNITE_RADIUS * IGNITE_RADIUS;
    ctx.query({ all: [C.Position, C.Health], none: [C.Burning] }, (row) => {
      const x = row.get(C.Position, "x");
      const y = row.get(C.Position, "y");
      for (const s of sparks) {
        if (s.used || (s.x - x) ** 2 + (s.y - y) ** 2 > r2) continue;
        s.used = true;
        ctx.commands.add(row.entity, C.Burning, { left: BURN_FOR, pulse: PULSE });
        ctx.commands.despawn(s.entity);
        break;
      }
    });
  },
};

const burn: System = {
  name: "Burn",
  reads: [],
  writes: [C.Health, C.Burning],
  commands: true,
  sees: ["Ignite"],
  run(ctx) {
    ctx.query({ all: [C.Health, C.Burning] }, (row) => {
      const left = row.get(C.Burning, "left") - ctx.dt;
      let pulse = row.get(C.Burning, "pulse") - ctx.dt;
      if (pulse <= 0) {
        pulse += PULSE;
        const health = row.get(C.Health, "value") - DAMAGE;
        row.set(C.Health, "value", health);
        if (health <= 0) ctx.commands.despawn(row.entity);
      }
      row.set(C.Burning, "left", left);
      row.set(C.Burning, "pulse", pulse);
      if (left <= 0) ctx.commands.remove(row.entity, C.Burning);
    });
  },
};

const flee: System = {
  name: "Flee",
  reads: [C.Health],
  writes: [C.Heading],
  run(ctx) {
    ctx.query({ all: [C.Health, C.Heading], changed: [C.Health] }, (row) => {
      const hurt = 1 - Math.max(0, row.get(C.Health, "value")) / 100;
      const turn = (0.7 + hurt) * (ctx.random.next() < 0.5 ? -1 : 1);
      row.set(C.Heading, "angle", wrap(row.get(C.Heading, "angle") + turn));
    });
  },
};

const cool: System = {
  name: "Cool",
  reads: [],
  writes: [C.Lifetime],
  commands: true,
  run(ctx) {
    ctx.query({ all: [C.Lifetime] }, (row) => {
      const before = row.get(C.Lifetime, "left");
      const left = before - ctx.dt;
      row.set(C.Lifetime, "left", left);
      if (left <= 0) ctx.commands.despawn(row.entity);
      else if (before > COOL_AT && left <= COOL_AT) ctx.commands.remove(row.entity, C.Hot);
    });
  },
};

function unitParts(x: number, y: number, heading: number): readonly Part[] {
  return [
    [C.Position, { x, y }],
    [C.Velocity, { x: Math.cos(heading) * UNIT_SPEED, y: Math.sin(heading) * UNIT_SPEED }],
    [C.Health, { value: 100 }],
    [C.Heading, { angle: heading }],
  ];
}

const arrive: System = {
  name: "Arrive",
  reads: [],
  writes: [],
  commands: true,
  run(ctx) {
    let count = 0;
    ctx.query({ all: [C.Health] }, () => count++);
    if (count >= UNITS || ctx.frame % 8 !== 0) return;
    const side = ctx.random.int(4);
    const along = ctx.random.next();
    const x = side === 0 ? 6 : side === 1 ? W - 6 : along * W;
    const y = side === 2 ? 6 : side === 3 ? H - 6 : along * H;
    const heading = wrap(Math.atan2(H / 2 - y, W / 2 - x) + ctx.random.range(-0.5, 0.5));
    ctx.commands.spawn(unitParts(x, y, heading));
  },
};

export const SYSTEMS: readonly System[] = [emit, wander, move, ignite, burn, flee, cool, arrive];

export function populate(world: World, random: Random): void {
  for (const e of EMITTERS) {
    world.spawn([
      [C.Position, { x: e.x, y: e.y }],
      [C.Emitter, { cooldown: 0, angle: e.angle, spin: e.spin }],
    ]);
  }
  for (let i = 0; i < UNITS; i++) {
    world.spawn(unitParts(random.range(40, W - 40), random.range(40, H - 40), random.range(0, Math.PI * 2)));
  }
}

export function createScene(kind: StorageKind, seed: number): Runner {
  const world = new World(kind, TYPES);
  const random = new Random(seed);
  populate(world, random);
  return new Runner(world, SYSTEMS, random, DT);
}

export type Pick = "unit" | "healthy" | "burning" | "spark" | "cool" | "dying" | "emitter" | "reused";

export type RecordedPick = "igniting" | "expiring" | "spawned" | "cooling";

export function fire(world: World, entity: Entity): Command {
  return world.has(entity, C.Burning) ? { kind: "remove", entity, type: C.Burning } : { kind: "add", entity, type: C.Burning, values: { left: BURN_FOR, pulse: PULSE } };
}

export function pickRecorded(runner: Runner, what: RecordedPick): Entity | null {
  for (const b of runner.buffers.values()) {
    for (const c of b.list) {
      if (what === "igniting" && c.kind === "add" && c.type === C.Burning) return c.entity;
      if (what === "expiring" && c.kind === "remove" && c.type === C.Burning) return c.entity;
      if (what === "cooling" && c.kind === "remove" && c.type === C.Hot) return c.entity;
      if (what === "spawned" && c.kind === "spawn") return c.entity;
    }
  }
  return null;
}

export function kindOf(world: World, entity: Entity): "emitter" | "spark" | "unit" | "other" {
  if (world.has(entity, C.Emitter)) return "emitter";
  if (world.has(entity, C.Lifetime)) return "spark";
  if (world.has(entity, C.Health)) return "unit";
  return "other";
}

export function pick(world: World, what: Pick): Entity | null {
  let best: Entity | null = null;
  let score = Infinity;
  const consider = (entity: Entity, s: number): void => {
    if (s < score) {
      score = s;
      best = entity;
    }
  };
  const center = (entity: Entity): number => {
    const x = world.get(entity, C.Position, "x") - W / 2;
    const y = world.get(entity, C.Position, "y") - H / 2;
    return x * x + y * y;
  };
  for (const entity of world.live()) {
    const types = new Set(world.typesOf(entity).map((t) => t.id));
    const has = (c: ComponentType): boolean => types.has(c.id);
    const inside = has(C.Position) && Math.abs(world.get(entity, C.Position, "x") - W / 2) < W / 2 - 30 && Math.abs(world.get(entity, C.Position, "y") - H / 2) < H / 2 - 30;
    if (what === "emitter" && has(C.Emitter)) consider(entity, center(entity));
    if (what === "unit" && has(C.Health) && !has(C.Burning)) consider(entity, center(entity));
    if (what === "healthy" && has(C.Health) && !has(C.Burning) && world.get(entity, C.Health, "value") >= 90) consider(entity, center(entity));
    if (what === "burning" && has(C.Burning)) consider(entity, -world.get(entity, C.Burning, "left") * 1000 + center(entity) / 1000);
    if (what === "spark" && has(C.Hot) && inside) consider(entity, -world.get(entity, C.Lifetime, "left"));
    if (what === "cool" && has(C.Lifetime) && !has(C.Hot) && inside) consider(entity, -world.get(entity, C.Lifetime, "left"));
    if (what === "dying" && has(C.Lifetime) && inside) consider(entity, world.get(entity, C.Lifetime, "left"));
    if (what === "reused" && has(C.Hot) && inside) consider(entity, -generationOf(entity) * 10 - world.get(entity, C.Lifetime, "left"));
  }
  return best;
}
