
import { CylinderGeometry, Group, type BufferGeometry, type Mesh } from "three";
import { rectOutline } from "../../scene/kit";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { approach, boxAt, carryLamps, cylinderAt, merge, type Lamp } from "./draw";

export const DECK_NAME = "core-deck";

const DOCK = { w: 3.8, d: 2.3, h: 0.12 };
const CHASSIS = { w: 3.4, d: 1.8, h: 0.3 };
const DECK_TOP = DOCK.h + CHASSIS.h;
const TOP = DECK_TOP + 0.1;
const BELT = { z: -0.42, x0: -1.58, x1: 1.32, w: 0.5 };
const RAIL = { z: 0.42, x0: -1.58, x1: 1.32, w: 0.46 };
const TURN = { x: 1.5, w: 0.34 };
const HOPPER = { x: -1.28, top: 1.38, mouth: 0.44, neck: 0.15, neckY: 0.7 };
const BEAM = { y: 1.8, h: 0.12, d: 0.16, x0: -0.92, x1: 1.12 };
const LEG = 0.07;

const PARTS = [
  { weight: 0.5, sign: 1 }, 
  { weight: 0.3, sign: 1 }, 
  { weight: 0.1, sign: -1 }, 
  { weight: 0.4, sign: -1 }, 
  { weight: 0.15, sign: -1 }, 
  { weight: 0.12, sign: -1 }, 
] as const;
const STATION_X = PARTS.map((_, i) => -0.66 + i * 0.32);
const COLUMN = { r: 0.07, perWeight: 1.1, cap: 0.1, capH: 0.035 };

const TOKEN = { w: 0.2, d: 0.32 };
const TOKEN_MIN = 0.06;
const TOKEN_MAX = 0.7;
const SUM_MIN = -PARTS.reduce((a, p) => a + (p.sign < 0 ? p.weight : 0), 0);
const SUM_MAX = PARTS.reduce((a, p) => a + (p.sign > 0 ? p.weight : 0), 0);
const heightFor = (sum: number): number => TOKEN_MIN + ((TOKEN_MAX - TOKEN_MIN) * (sum - SUM_MIN)) / (SUM_MAX - SUM_MIN);
const TOKEN_REST = heightFor(0);
const RANKS = 7;
const slotX = (k: number): number => RAIL.x0 + 0.22 + k * 0.3;
const REJECT_X = 1.0;
const SPEED = 0.75;
const RAIL_SPEED = 1.1;
const POOL = 16;
const SELF_FEED = 0.9;

const PIN_IN = { x: 1.79, z: 0 };
const PIN_OUT = { x: -0.2, z: 1.03 };
const PIN = { w: 0.16, h: 0.18 };
const EAR = 0.3;
const EAR_Y = DOCK.h + PIN.h + 0.07;

const NAMES = ["candidates", "scoring", "rank", "explain", "consensus", "outlook", "trip", "marine"] as const;

type State = "idle" | "drop" | "belt" | "turn" | "rail" | "out";

interface Token {
  mesh: Mesh;
  state: State;
  x: number;
  y: number;
  z: number;
  h: number;
  target: number;
  grow: number;
  parts: number[];
  next: number;
  score: number;
}

function weatherParts(): number[] {
  const u = Math.random();
  const r = Math.random;
  return [0.15 + 0.85 * u, r(), 1 - u, (1 - u) * (0.4 + 0.6 * r()), (1 - u) * r(), r()].map((k, i) => PARTS[i].sign * PARTS[i].weight * k);
}

const sumOf = (parts: readonly number[]): number => parts.reduce((a, b) => a + b, 0);

function funnel(rTop: number, rBottom: number, h: number): BufferGeometry {
  return new CylinderGeometry(rTop, rBottom, h, 4, 1).rotateY(Math.PI / 4).translate(0, h / 2, 0);
}

function buildDock(kit: Kit): void {
  kit.solid(boxAt(DOCK.w, DOCK.h, DOCK.d, 0, 0, 0), { tone: 0.36 });
  kit.lines(rectOutline(0, DOCK.h + 0.003, 0, CHASSIS.w + 0.08, CHASSIS.d + 0.08), { opacity: 0.8 });
  const pins = [PIN_IN, PIN_OUT].flatMap((p) => [
    boxAt(PIN.w, PIN.h, PIN.w, p.x, DOCK.h, p.z),
    boxAt(0.04, 0.07, 0.04, p.x - 0.04, DOCK.h + PIN.h, p.z),
    boxAt(0.04, 0.07, 0.04, p.x + 0.04, DOCK.h + PIN.h, p.z),
  ]);
  kit.solid(merge(pins), { tone: 0.72 });
}

function buildChassis(kit: Kit, deck: Group): void {
  deck.add(
    kit.solid(
      merge([
        boxAt(CHASSIS.w, CHASSIS.h, CHASSIS.d, 0, DOCK.h, 0),
        boxAt(EAR, DECK_TOP - EAR_Y, EAR, PIN_IN.x, EAR_Y, PIN_IN.z),
        boxAt(EAR, DECK_TOP - EAR_Y, EAR, PIN_OUT.x, EAR_Y, PIN_OUT.z),
      ]),
      { tone: 0.3 },
    ),
  );
  const bedH = TOP - DECK_TOP;
  const turnZ0 = BELT.z - BELT.w / 2;
  const turnZ1 = RAIL.z + RAIL.w / 2;
  deck.add(
    kit.solid(
      merge([
        boxAt(BELT.x1 - BELT.x0, bedH, BELT.w, (BELT.x0 + BELT.x1) / 2, DECK_TOP, BELT.z),
        boxAt(RAIL.x1 - RAIL.x0, bedH, RAIL.w, (RAIL.x0 + RAIL.x1) / 2, DECK_TOP, RAIL.z),
        boxAt(TURN.w, bedH, turnZ1 - turnZ0, TURN.x, DECK_TOP, (turnZ0 + turnZ1) / 2),
        boxAt(RAIL.x1 - RAIL.x0, 0.06, 0.03, (RAIL.x0 + RAIL.x1) / 2, TOP, RAIL.z - RAIL.w / 2 + 0.015),
      ]),
      { tone: 0.44 },
    ),
  );
  const ticks: number[] = [];
  const front = RAIL.z + RAIL.w / 2 - 0.02;
  for (let k = 0; k < RANKS; k++) ticks.push(slotX(k), TOP + 0.003, front, slotX(k), TOP + 0.003, front - (k === 0 ? 0.14 : 0.07));
  ticks.push(...rectOutline(REJECT_X, TOP + 0.003, RAIL.z + 0.02, 0.2, 0.24));
  deck.add(kit.lines(ticks, { opacity: 0.75 }));
}

function buildCleats(kit: Kit, deck: Group): (dt: number) => void {
  const pitch = 0.16;
  const pts: number[] = [];
  const [z0, z1] = [BELT.z - BELT.w / 2 + 0.04, BELT.z + BELT.w / 2 - 0.04];
  for (let x = BELT.x0 + 0.02; x < BELT.x1 - pitch; x += pitch) pts.push(x, TOP + 0.003, z0, x, TOP + 0.003, z1);
  const cleats = kit.lines(pts, { opacity: 0.4 });
  deck.add(cleats);
  let s = 0;
  return (dt) => {
    s = (s + dt * SPEED) % pitch;
    cleats.position.x = s;
  };
}

function buildHopper(kit: Kit, deck: Group): void {
  const { x, top, mouth, neck, neckY } = HOPPER;
  const z = BELT.z;
  const postZ = z - 0.42;
  deck.add(
    kit.solid(
      merge([
        funnel(mouth, neck, top - neckY).translate(x, neckY, z),
        funnel(neck, neck, 0.1).translate(x, neckY - 0.1, z),
        boxAt(LEG, 1.02 - DECK_TOP, LEG, x, DECK_TOP, postZ),
        boxAt(LEG, LEG, 0.3, x, 0.95, postZ + 0.15),
      ]),
      { tone: 0.62 },
    ),
  );
  const r = (mouth / Math.SQRT2) * 0.78;
  deck.add(kit.lines(rectOutline(x, top + 0.003, z, r * 2, r * 2), { opacity: 0.7 }));
}

function buildGantry(kit: Kit, deck: Group): void {
  const legZ = BELT.w / 2 + 0.08;
  const legH = BEAM.y + BEAM.h - DECK_TOP;
  const ends = [BEAM.x0 + LEG / 2, BEAM.x1 - LEG / 2];
  deck.add(
    kit.solid(
      merge([
        ...ends.flatMap((x) => [
          boxAt(LEG, legH, LEG, x, DECK_TOP, BELT.z - legZ),
          boxAt(LEG, legH, LEG, x, DECK_TOP, BELT.z + legZ),
          boxAt(LEG, BEAM.h, legZ * 2, x, BEAM.y, BELT.z),
        ]),
        boxAt(BEAM.x1 - BEAM.x0, BEAM.h, BEAM.d, (BEAM.x0 + BEAM.x1) / 2, BEAM.y, BELT.z),
      ]),
      { tone: 0.5 },
    ),
  );
}

function buildColumn(kit: Kit, deck: Group, i: number): Mesh {
  const { weight, sign } = PARTS[i];
  const length = weight * COLUMN.perWeight;
  const g =
    sign > 0
      ? merge([cylinderAt(COLUMN.r, length, 0, BEAM.h, 0, 16), cylinderAt(COLUMN.cap, COLUMN.capH, 0, BEAM.h + length, 0, 20)])
      : merge([cylinderAt(COLUMN.r, length, 0, -length, 0, 16), cylinderAt(COLUMN.cap, COLUMN.capH, 0, -length - COLUMN.capH, 0, 20)]);
  const mesh = kit.solid(g, { at: [STATION_X[i], BEAM.y, BELT.z], tone: sign > 0 ? 0.78 : 0.46, edgeAngle: 40 });
  deck.add(mesh);
  return mesh;
}

function buildModules(kit: Kit, deck: Group): void {
  const cells: BufferGeometry[] = [];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 9; col++) cells.push(boxAt(0.3, 0.18, 0.4, -1.52 + col * 0.36, DOCK.h + 0.05, -0.55 + row * 0.55));
  }
  deck.add(kit.solid(merge(cells), { tone: 0.72, inner: true }));
}

function build(kit: Kit): CustomBuild {
  const deck = new Group();
  deck.name = DECK_NAME;
  kit.group.add(deck);

  buildDock(kit);
  buildChassis(kit, deck);
  const cleats = buildCleats(kit, deck);
  buildHopper(kit, deck);
  buildGantry(kit, deck);
  const columns = PARTS.map((_, i) => ({ mesh: buildColumn(kit, deck, i), tap: 0 }));
  buildModules(kit, deck);

  const stationLamps: Lamp[] = STATION_X.map((x) => kit.indicator([x, BEAM.y + BEAM.h / 2, BELT.z + BEAM.d / 2 + 0.005], { size: 0.045 }));
  const intakeLamp = kit.indicator([HOPPER.x, HOPPER.top, BELT.z + 0.3], { size: 0.05 });
  const inLamp = kit.indicator([PIN_IN.x, DECK_TOP + 0.005, PIN_IN.z], { size: 0.05 });
  const outLamp = kit.indicator([PIN_OUT.x, DECK_TOP + 0.005, PIN_OUT.z], { size: 0.05 });
  carryLamps(kit, deck);

  const spots: Vec3[] = [
    [HOPPER.x, HOPPER.top + 0.05, BELT.z + 0.3],
    [STATION_X[2], BEAM.y + BEAM.h, BELT.z + 0.1],
    [slotX(3), TOP + 0.1, RAIL.z + 0.25],
    ...[0, 2, 4, 6, 8].map((col): Vec3 => [-1.52 + col * 0.36, DOCK.h + 0.23, 0.75]),
  ];
  NAMES.forEach((name, i) => kit.inside(name, spots[i]));

  const tokens: Token[] = Array.from({ length: POOL }, () => {
    const mesh = kit.box([TOKEN.w, 1, TOKEN.d], { tone: 0.88 });
    deck.add(mesh);
    mesh.visible = false;
    return { mesh, state: "idle", x: 0, y: 0, z: 0, h: 0, target: 0, grow: 0, parts: [], next: 0, score: 0 };
  });
  const ranked: Token[] = [];
  let sweep = -1;
  let feed = 0;
  let plugged = true;

  function spawn(): void {
    const t = tokens.find((k) => k.state === "idle");
    if (!t) return; 
    t.parts = weatherParts();
    t.state = "drop";
    [t.x, t.y, t.z] = [HOPPER.x, HOPPER.neckY - 0.08, BELT.z];
    t.h = t.target = TOKEN_REST;
    t.grow = 0;
    t.next = 0;
    t.mesh.visible = true;
    intakeLamp.pulse(0.9);
  }

  function rerank(): void {
    ranked.sort((a, b) => b.score - a.score);
    while (ranked.length > RANKS) {
      const last = ranked.pop();
      if (last) last.state = "out";
    }
  }

  function toRail(t: Token): void {
    t.score = t.target;
    const last = ranked[RANKS - 1];
    if (last && t.score <= last.score) {
      t.state = "out";
      return;
    }
    t.state = "rail";
    ranked.push(t);
    rerank();
    outLamp.pulse(0.7);
  }

  kit.onArrive((flowId) => {
    if (flowId === "cities") spawn();
    else if (flowId === "score") inLamp.pulse(0.8);
    else if (flowId === "forecasts") rescore();
  });

  function rescore(): void {
    sweep = 0;
    const t = ranked[Math.floor(Math.random() * ranked.length)];
    if (!t) return;
    t.score = t.target = heightFor(sumOf(weatherParts()));
    rerank();
    outLamp.pulse(0.5);
  }

  kit.animate((dt) => {
    cleats(dt);
    const docked = deck.position.y < 0.02;
    if (docked !== plugged) {
      plugged = docked;
      inLamp.pulse(1);
      outLamp.pulse(1);
    }
    if (!docked) {
      feed += dt * SELF_FEED;
      if (feed >= 1) {
        feed -= 1;
        spawn();
        if (Math.random() < 0.6) rescore();
      }
    }
    if (sweep >= 0) {
      const before = Math.floor(sweep / 0.07);
      sweep += dt;
      const after = Math.min(Math.floor(sweep / 0.07), PARTS.length);
      for (let i = before; i < after; i++) stationLamps[i]?.pulse(0.5);
      if (after >= PARTS.length) sweep = -1;
    }
    columns.forEach((c, i) => {
      c.tap = Math.max(c.tap - dt * 4, 0);
      c.mesh.position.y = BEAM.y + PARTS[i].sign * 0.05 * Math.sin(c.tap * Math.PI);
    });
    for (const t of tokens) moveToken(t, dt);
  });

  function moveToken(t: Token, dt: number): void {
    if (t.state === "idle") return;
    if (t.state === "drop") {
      t.y = approach(t.y, TOP, dt * 1.2);
      t.grow = Math.min(t.grow + dt * 4, 1);
      if (t.y <= TOP) t.state = "belt";
    } else if (t.state === "belt") {
      t.x += dt * SPEED;
      while (t.next < PARTS.length && t.x >= STATION_X[t.next]) {
        const i = t.next++;
        t.target = heightFor(sumOf(t.parts.slice(0, i + 1)));
        stationLamps[i].pulse(0.35 + Math.abs(t.parts[i]) / PARTS[i].weight * 0.65);
        columns[i].tap = 1;
      }
      if (t.x >= TURN.x) [t.x, t.state] = [TURN.x, "turn"];
    } else if (t.state === "turn") {
      t.z = approach(t.z, RAIL.z, dt * SPEED);
      if (t.z >= RAIL.z) toRail(t);
    } else if (t.state === "rail") {
      t.x = approach(t.x, slotX(ranked.indexOf(t)), dt * RAIL_SPEED);
    } else {
      t.x = approach(t.x, REJECT_X, dt * RAIL_SPEED);
      if (Math.abs(t.x - REJECT_X) < 0.01) {
        t.y -= dt * 0.8;
        t.grow = Math.max(t.grow - dt * 3, 0);
        if (t.grow <= 0) {
          t.state = "idle";
          t.mesh.visible = false;
          return;
        }
      }
    }
    t.h += (t.target - t.h) * (1 - Math.exp(-dt * 7));
    t.mesh.position.set(t.x, t.y, t.z);
    t.mesh.scale.set(Math.max(t.grow, 0.001), Math.max(t.h * t.grow, 0.001), Math.max(t.grow, 0.001));
  }

  return { top: BEAM.y + BEAM.h + PARTS[0].weight * COLUMN.perWeight + COLUMN.capH };
}

export const coreShape: PieceShape = { kind: "custom", build };

export const DECK_CORNER = { x: -CHASSIS.w / 2, z: CHASSIS.d / 2, seat: DOCK.h };

export const CORE_PORTS = {
  intake: [HOPPER.x, HOPPER.top + 0.04, BELT.z] as Vec3,
  uplink: [HOPPER.x + 0.25, 1.0, BELT.z - 0.45] as Vec3,
  forecasts: [STATION_X[3] - 0.16, BEAM.y + BEAM.h + 0.02, BELT.z] as Vec3,
  calls: [PIN_IN.x + PIN.w / 2 + 0.02, DOCK.h + PIN.h * 0.6, PIN_IN.z] as Vec3,
  ranked: [PIN_OUT.x, DOCK.h + PIN.h * 0.6, PIN_OUT.z + PIN.w / 2 + 0.02] as Vec3,
};
