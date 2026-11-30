import type { SceneSpec } from "../scene/types";
import { directBeat, gridBeat, reachBeat, standaloneBeat } from "./where-sunny/beats";
import { cacheShape, CACHE_IN } from "./where-sunny/cache";
import { citiesShape, CITIES_OUT } from "./where-sunny/cities";
import { coreShape, CORE_PORTS } from "./where-sunny/core";
import { hooksShape, HOOKS_PORTS } from "./where-sunny/hooks";
import { AT, world } from "./where-sunny/layout";
import { MAP_RADIUS, MAP_TOP, mapLayer, resetWeather, tierRadius, type TierId } from "./where-sunny/map";
import { meteoShape, METEO_PORT } from "./where-sunny/meteo";
import { swShape, SW_GATE } from "./where-sunny/sw";

const ringMark = (id: TierId, label: string, angle: number): { id: string; label: string; at: [number, number, number] } => {
  const r = tierRadius(id);
  return { id, label, at: [Math.cos(angle) * r, MAP_TOP + 0.05, Math.sin(angle) * r] };
};

const port = (dx: number): [number, number, number] => {
  const p = world("meteo", METEO_PORT);
  return [p[0] + dx, p[1], p[2]];
};

export const scene: SceneSpec = {
  slug: "where-sunny",
  overview: { position: [12.5, 23, 22.5], target: [0.4, 1.0, -3.8] },
  lamp: { position: [-3, 26, 6], target: [0, 0, -4], angle: 0.52 },
  preview: { device: "phone", position: [1.0, 3.0, 2.0], rotationY: 0.51, tilt: 0.22, width: 2.2 },
  chambers: [],
  marks: [ringMark("day", "Day trip", 0.9), ringMark("getaway", "Getaway", 0.75), { id: "home", label: "Home", at: [0, MAP_TOP + 1.05, 0] }],
  pieces: [
    {
      id: "ui",
      position: [0, 0, 0],
      shape: { kind: "drum", radius: MAP_RADIUS, height: MAP_TOP },
      plain: true,
      labelAt: [-MAP_RADIUS * 0.72, MAP_TOP + 0.3, MAP_RADIUS * 0.72],
    },
    {
      id: "sw",
      position: AT.sw,
      shape: swShape,
      labelAt: [-1.3, 2.4, 0.3],
      inside: ["app shell", "map tiles", "cities.json"],
    },
    {
      id: "data",
      position: AT.data,
      shape: citiesShape,
      labelAt: [0.6, 1.55, 0.6],
    },
    {
      id: "core",
      position: AT.core,
      shape: coreShape,
      inside: ["candidates", "scoring", "rank", "explain", "consensus", "outlook", "trip", "marine"],
    },
    {
      id: "hooks",
      position: AT.hooks,
      shape: hooksShape,
      inside: ["useSunnyPlaces", "usePlaceForecast", "useTripPlan", "useDriveRoute"],
    },
    {
      id: "cache",
      position: AT.cache,
      shape: cacheShape,
    },
    {
      id: "meteo",
      position: AT.meteo,
      external: true,
      shape: meteoShape,
      labelAt: [2.2, 0.35, 0.5],
      inside: ["forecast", "air quality", "marine", "archive", "geocoding"],
    },
  ],
  flows: [
    {
      id: "cities",
      from: "data",
      to: "core",
      kind: "call",
      path: [world("data", CITIES_OUT), [-4.6, 1.5, -10.3], [-3.3, 1.95, -10.8], world("core", CORE_PORTS.intake)],
      rate: 0.8,
      speed: 2.0,
      label: "cities.json",
    },
    {
      id: "batches",
      from: "core",
      to: "meteo",
      kind: "call",
      path: [world("core", CORE_PORTS.uplink), [-2.9, 2.5, -11.9], [-3.0, 3.6, -12.9], port(-0.04)],
      rate: 0.35,
      burst: 4,
      speed: 3.0,
      label: "100 places a request",
    },
    {
      id: "forecasts",
      from: "meteo",
      to: "core",
      kind: "event",
      path: [port(0.08), [-2.0, 3.5, -12.5], [-1.3, 2.7, -11.3], world("core", CORE_PORTS.forecasts)],
      rate: 1.4,
      speed: 2.6,
      label: "forecasts",
    },
    {
      id: "score",
      from: "hooks",
      to: "core",
      kind: "call",
      path: [world("hooks", HOOKS_PORTS.score), [1.6, 0.42, -10.4], world("core", CORE_PORTS.calls)],
      rate: 1.0,
      speed: 1.8,
    },
    {
      id: "persist",
      from: "hooks",
      to: "cache",
      kind: "call",
      path: [world("hooks", HOOKS_PORTS.persist), [6.1, 0.55, -10.1], world("cache", CACHE_IN)],
      rate: 0.6,
      speed: 1.6,
      label: "saved queries",
    },
    {
      id: "ask",
      from: "ui",
      to: "hooks",
      kind: "call",
      path: [[2.4, 0.45, -6.8], [2.9, 0.75, -8.2], world("hooks", HOOKS_PORTS.ask)],
      rate: 0.8,
      speed: 1.8,
    },
    {
      id: "ranked",
      from: "core",
      to: "ui",
      kind: "event",
      path: [world("core", CORE_PORTS.ranked), [-1.4, 1.6, -7.6], [-0.7, 2.4, -4.2], [0, 1.2, 0]],
      rate: 0.9,
      speed: 3.0,
      label: "ranked places",
    },
    {
      id: "offline",
      from: "sw",
      to: "ui",
      kind: "call",
      path: [world("sw", SW_GATE), [-5.0, 0.5, -7.0], [-4.4, 0.45, -5.6]],
      rate: 0.6,
      speed: 1.4,
    },
  ],
  chapters: [
    { decision: 0, shot: { position: [11.5, 9, 6], target: [1.6, 2.2, -11.8] }, flows: ["batches", "forecasts", "persist"], beat: "direct" },
    { decision: 1, shot: { position: [-1.6, 30, 7.5], target: [-1.6, 0, -3.4] }, flows: ["cities", "offline"], beat: "grid" },
    { decision: 2, shot: { position: [5.8, 7.8, 0.4], target: [0.6, 1.8, -10.1] }, flows: ["score", "ranked"], beat: "standalone" },
    { decision: 3, shot: { position: [11, 17, 15], target: [0, 0, -0.5] }, flows: ["ranked"], beat: "reach" },
  ],
  ambient: mapLayer,
  resetBeats: resetWeather,
  beats: {
    direct: directBeat,
    grid: gridBeat,
    standalone: standaloneBeat,
    reach: reachBeat,
  },
};
