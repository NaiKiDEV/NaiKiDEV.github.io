import { Box3, BoxGeometry, Group, Vector3, type BufferGeometry, type Material } from "three";
import type { CustomBuild, FlowSpec, Kit, KitSolidOptions, PieceShape, PieceSpec, Vec3 } from "../../scene/types";
import { panelsShape } from "../commiq-editor/panels";
import { storesShape } from "../commiq-editor/stores";
import { xtermShape } from "../commiq-editor/xterm";
import { storeShape } from "../commiq/store";
import { orreryShape } from "../from-dust/orrery";
import { gameShape } from "../gdui/game";
import { hubShape } from "../ssh-chat/hub";
import { terminalsShape } from "../ssh-chat/terminals";
import { cancelShape } from "../ts-ctx/cancel";
import { rootShape } from "../ts-ctx/root";
import { budgetShape } from "../ts-ctx/timer";
import { valueShape } from "../ts-ctx/value";
import { MAP_RADIUS, MAP_TOP, mapLayer } from "../where-sunny/map";

interface Link {
  from: Vec3;
  to: Vec3;
  lift?: number;
  rate?: number;
}

export interface Exhibit {
  shape: PieceShape;
  scale: number;
  opens: string;
  labelAt: NonNullable<PieceSpec["labelAt"]>;
  links?: readonly Link[];
}

interface Signal {
  flow: string;
  every: number;
  departs?: boolean;
}

interface Part {
  shape: PieceShape;
  at?: Vec3;
  block?: { w: number; d: number };
  opens?: boolean;
  signals?: readonly Signal[];
}

const ORIGIN: Vec3 = [0, 0, 0];
const HIT_HEIGHT = 0.02;
export const OPENING_PART = "opening-part";

function partKit(kit: Kit, at: Vec3, signals: readonly Signal[], opens: boolean): Kit {
  const group = new Group();
  if (opens) group.name = OPENING_PART;
  group.position.set(...at);
  kit.group.add(group);
  const arrivals: ((flowId: string) => void)[] = [];
  const departures: ((flowId: string) => void)[] = [];
  const waits = signals.map((s, i) => s.every * (0.3 + (i % 3) * 0.3));
  kit.animate((dt) => {
    signals.forEach((s, i) => {
      waits[i] -= dt;
      if (waits[i] > 0) return;
      waits[i] += s.every;
      for (const fn of s.departs ? departures : arrivals) fn(s.flow);
    });
  });
  function own<T extends Parameters<Group["add"]>[0]>(object: T): T {
    group.add(object);
    return object;
  }
  const local = ([x, y, z]: Vec3): Vec3 => [x + at[0], y + at[1], z + at[2]];
  return {
    ...kit,
    group,
    solid: (geometry: BufferGeometry, options?: KitSolidOptions) => own(kit.solid(geometry, options)),
    box: (size, options) => own(kit.box(size, options)),
    cylinder: (radius, height, options) => own(kit.cylinder(radius, height, options)),
    lines: (points, options) => own(kit.lines(points, options)),
    indicator: (point, options) => kit.indicator(local(point), options),
    onArrive: (fn) => void arrivals.push(fn),
    onDepart: (fn) => void departures.push(fn),
  };
}

function hitArea(kit: Kit): void {
  const box = new Box3().setFromObject(kit.group);
  box.applyMatrix4(kit.group.matrixWorld.clone().invert());
  const size = box.getSize(new Vector3());
  const centre = box.getCenter(new Vector3());
  const plate = kit.solid(new BoxGeometry(size.x, HIT_HEIGHT, size.z), { at: [centre.x, HIT_HEIGHT / 2, centre.z], noEdges: true, castShadow: false });
  (plate.material as Material).visible = false;
}

function group(parts: readonly Part[]): PieceShape {
  return {
    kind: "custom",
    build(kit) {
      let top = 0;
      for (const { shape, at = ORIGIN, block, signals = [], opens = false } of parts) {
        if (shape.kind !== "custom") continue;
        if (block) kit.solid(new BoxGeometry(block.w, at[1], block.d).translate(at[0], at[1] / 2, at[2]), { tone: 0.26 });
        top = Math.max(top, at[1] + shape.build(partKit(kit, at, signals, opens)).top);
      }
      hitArea(kit);
      return { top };
    },
  };
}

function buildMap(kit: Kit): CustomBuild {
  kit.cylinder(MAP_RADIUS, MAP_TOP, { segments: 96, tone: 0.4 });
  const layer = mapLayer({
    add: (object) => kit.group.add(object),
    pixelRatio: () => Math.min(window.devicePixelRatio || 1, 2) * 0.5,
  });
  kit.animate((dt, time) => layer.update(dt, time));
  return { top: MAP_TOP + 1 };
}

export function exhibitFlows(id: string, { scale, links = [] }: Exhibit, origin: Vec3): FlowSpec[] {
  const place = (p: Vec3): Vec3 => [origin[0] + p[0] * scale, origin[1] + p[1] * scale, origin[2] + p[2] * scale];
  return links.map(({ from, to, lift = 0.6, rate = 0.4 }, i) => ({
    id: `${id}:${i}`,
    from: id,
    to: id,
    kind: "call",
    path: [place(from), place([(from[0] + to[0]) / 2, Math.max(from[1], to[1]) + lift, (from[2] + to[2]) / 2]), place(to)],
    rate,
    speed: 1.5,
  }));
}

export const exhibits: Readonly<Partial<Record<string, Exhibit>>> = {
  "commiq-editor": {
    scale: 0.74,
    opens: "panels",
    labelAt: [-2.9, 0, 3.4],
    links: [
      { from: [0.6, 1.4, -0.8], to: [-1.9, 1.35, 1.5], rate: 0.5 },
      { from: [1.2, 1.2, 1.2], to: [1.6, 1.5, -0.8], lift: 0.4, rate: 0.7 },
    ],
    shape: group([
      { shape: panelsShape, opens: true, at: [0, 0, -1.2] },
      { shape: storesShape, at: [-1.9, 0, 1.5], signals: [{ flow: "commands", every: 2.1 }] },
      { shape: xtermShape, at: [1.2, 0, 1.7], signals: [{ flow: "pty", every: 0.4 }] },
    ]),
  },
  commiq: {
    scale: 0.9,
    opens: "store",
    labelAt: [-2.2, 0, 1.75],
    shape: group([{ shape: storeShape, opens: true, signals: [{ flow: "command", every: 2.4 }] }]),
  },
  "where-sunny": { scale: 0.36, opens: "ui", labelAt: [-7.4, 0, 7.8], shape: { kind: "custom", build: buildMap } },
  "from-dust": {
    scale: 1.05,
    opens: "scene",
    labelAt: [-2.1, 0, 2.5],
    links: [{ from: [-1.92, 0.5, 0.5], to: [0, 0.8, 0], lift: 0.5 }],
    shape: group([
      {
        shape: orreryShape,
        opens: true,
        signals: [
          { flow: "broadcast", every: 2.6 },
          { flow: "read", every: 1.7, departs: true },
        ],
      },
    ]),
  },
  gdui: { scale: 1.25, opens: "game", labelAt: [-1.3, 0, 1.9], links: [{ from: [1.7, 0.5, 0.85], to: [1.0, 1.4, -1.05], lift: 0.3, rate: 0.5 }], shape: group([{ shape: gameShape, opens: true, signals: [{ flow: "snapshots", every: 0.6 }] }]) },
  "ssh-chat": {
    scale: 0.9,
    opens: "hub",
    labelAt: [-2.4, 0, 2.5],
    links: [
      { from: [-1.5, 0.6, -0.9], to: [0.6, 0.5, -0.3], rate: 0.45 },
      { from: [-1.6, 0.6, 1.0], to: [1.7, 0.5, 0.7], rate: 0.35 },
    ],
    shape: group([
      { shape: terminalsShape, at: [-2.1, 0, 0], signals: [{ flow: "key", every: 2.7, departs: true }, { flow: "key2", every: 3.5, departs: true }] },
      { shape: hubShape, opens: true, at: [1.2, 0, 0], signals: [{ flow: "send", every: 1.5 }, { flow: "nudge", every: 1.5, departs: true }] },
    ]),
  },
  "ts-ctx": {
    scale: 0.66,
    opens: "value",
    labelAt: [-2.7, 0, 4.0],
    links: [
      { from: [0, 2.3, -2.2], to: [0, 1.7, -0.5], rate: 0.45 },
      { from: [-0.6, 1.6, 0.6], to: [-1.4, 1.1, 2.0], rate: 0.4 },
      { from: [0.6, 1.6, 0.6], to: [1.4, 1.1, 2.0], rate: 0.3 },
    ],
    shape: group([
      { shape: rootShape, at: [0, 1.8, -2.9], block: { w: 2.9, d: 2.7 } },
      { shape: valueShape, opens: true, at: [0, 1.2, -0.1], block: { w: 2.9, d: 2.8 }, signals: [{ flow: "lookup", every: 2.4 }] },
      { shape: budgetShape, at: [-1.4, 0.6, 2.4], block: { w: 2.7, d: 2.1 }, signals: [{ flow: "derive-timeout", every: 2.2 }] },
      { shape: cancelShape, at: [1.4, 0.6, 2.4], block: { w: 2.7, d: 2.1 }, signals: [{ flow: "derive-cancel", every: 2.9 }] },
    ]),
  },
};
