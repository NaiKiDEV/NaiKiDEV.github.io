import type { SceneSpec, Vec3 } from "../scene/types";
import { catchupBeat, freezeBeat, seriesBeat, splitBeat } from "./from-dust/beats";
import { BUS_IN, BUS_OUT, busShape } from "./from-dust/bus";
import { ECONOMY_IN, economyShape } from "./from-dust/economy";
import { AT, route, world } from "./from-dust/layout";
import { LOOP_TICK, loopShape } from "./from-dust/loop";
import { SCENE_HUB, SCENE_READ, orreryShape } from "./from-dust/orrery";
import { SAVE_IN, SAVE_OUT, saveShape } from "./from-dust/save";
import { resetFromDust } from "./from-dust/state";
import { storePort, storeShape } from "./from-dust/store";
import { UI_ACTIONS, uiShape } from "./from-dust/ui";

const at = (piece: Parameters<typeof world>[0], local: Vec3): Vec3 => world(piece, local);

export const scene: SceneSpec = {
  slug: "from-dust",
  overview: { position: [8.0, 11.2, 16.4], target: [2.0, 0.5, 0.8] },
  chambers: [],
  preview: { device: "window", position: [6.6, 2.2, 0.6], tilt: 0.12, width: 4.2, hides: ["scene"] },
  pieces: [
    {
      id: "ui",
      position: AT.ui,
      shape: uiShape,
      labelAt: [-1.1, 2.55, 0],
      inside: ["resources", "the chain: ×1 ×10 ×100 max", "synergy web", "doctrines", "collapse", "supernova"],
    },
    {
      id: "loop",
      position: AT.loop,
      shape: loopShape,
      labelAt: [-0.95, 1.95, 0],
      inside: ["requestAnimationFrame", "100 ms accumulator", "tick(dt)"],
    },
    {
      id: "store",
      position: AT.store,
      shape: storeShape,
      inside: ["mass", "counts ×14", "purchased ×14", "darkMatter", "owned upgrades"],
    },
    {
      id: "economy",
      position: AT.economy,
      shape: economyShape,
      labelAt: [0.3, 1.45, -0.75],
      inside: ["advance()", "simulate(): 120 steps", "globalMultiplier()", "bulkCostOfTier()", "dmGainOf()"],
    },
    {
      id: "save",
      position: AT.save,
      shape: saveShape,
      labelAt: [-0.3, 1.55, 0],
      inside: ["from-dust-save-v4", "{ __dec } replacer", "onRehydrateStorage"],
    },
    {
      id: "bus",
      position: AT.bus,
      shape: busShape,
      labelAt: [0, 1.75, 0],
      inside: ["state", "build", "upgrade", "supernova", "collapse", "reset"],
    },
    {
      id: "scene",
      position: AT.scene,
      shape: orreryShape,
      labelAt: [0.4, 1.1, -1.5],
      inside: ["WorldScene, alive guard", "mass core", "one orbit per tier", "Aether to Monad, locked", "Pixelate filter"],
    },
  ],
  flows: [
    {
      id: "actions",
      from: "ui",
      to: "store",
      kind: "call",
      path: route(at("ui", UI_ACTIONS), storePort("actions"), { lift: 0.35 }),
      rate: 0.7,
      speed: 2.2,
      label: "actions",
    },
    {
      id: "tick",
      from: "loop",
      to: "store",
      kind: "call",
      path: route(at("loop", LOOP_TICK), storePort("tick"), { lift: 0.3 }),
      rate: 10,
      speed: 3.4,
      label: "tick every 100 ms",
    },
    {
      id: "advance",
      from: "store",
      to: "economy",
      kind: "call",
      path: route(storePort("advance"), at("economy", ECONOMY_IN), { lift: 0.5, drop: 0.45 }),
      rate: 1.6,
      speed: 2.4,
      label: "advance()",
    },
    {
      id: "persist",
      from: "store",
      to: "save",
      kind: "call",
      path: route(storePort("persist"), at("save", SAVE_IN), { lift: 0.5, drop: 0.45 }),
      rate: 1.2,
      speed: 2.4,
      label: "persist",
    },
    {
      id: "rehydrate",
      from: "save",
      to: "store",
      kind: "call",
      path: route(at("save", SAVE_OUT), storePort("rehydrate"), { lift: 0.1, bend: -0.25 }),
      rate: 0.12,
      speed: 2.0,
      label: "on load",
    },
    {
      id: "signals",
      from: "store",
      to: "bus",
      kind: "event",
      path: route(storePort("signals"), at("bus", BUS_IN), { lift: 0.25 }),
      rate: 0.8,
      speed: 2.6,
      label: "signals",
    },
    {
      id: "broadcast",
      from: "bus",
      to: "scene",
      kind: "event",
      path: route(at("bus", BUS_OUT), at("scene", SCENE_HUB), { lift: 0.3, drop: 0.4 }),
      rate: 0.8,
      speed: 2.6,
    },
    {
      id: "read",
      from: "scene",
      to: "store",
      kind: "call",
      path: route(at("scene", SCENE_READ), storePort("read"), { lift: 0.4, bend: -0.3 }),
      rate: 0.8,
      speed: 2.8,
      label: "getState()",
    },
  ],
  chapters: [
    { decision: 0, flows: ["actions", "signals", "broadcast", "read"], beat: "split" },
    { decision: 1, flows: ["tick"], beat: "freeze" },
    { decision: 2, flows: ["tick", "advance", "rehydrate"], beat: "catchup" },
    { decision: 3, shot: { position: [3.6, 5.2, 12.6], target: [0.6, 0.8, 4.0] }, flows: ["persist", "advance"], beat: "series" },
  ],
  resetBeats: resetFromDust,
  beats: {
    split: splitBeat,
    freeze: freezeBeat,
    catchup: catchupBeat,
    series: seriesBeat,
  },
};
