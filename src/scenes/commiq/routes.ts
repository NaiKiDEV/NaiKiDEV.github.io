import type { Vec3 } from "../../scene/types";
import { BUS_PORTS } from "./bus";
import { DEVTOOLS_PORTS } from "./devtools";
import { HANDLER_PORTS } from "./handlers";
import { HOOKS_PORTS } from "./hooks";
import { world } from "./layout";
import { PLUGIN_PORTS } from "./plugins";
import { STORE_PORTS } from "./store";

const intake = world("store", STORE_PORTS.intake);
const mast = world("store", STORE_PORTS.mast);

export const ROUTES = {
  command: [world("ui", HOOKS_PORTS.command), [-4.7, 1.55, 1.9], [-3.5, 1.25, 0.6], intake],
  events: [mast, [-0.2, 3.2, -1.3], [-0.5, 2.3, -3.1], world("handlers", HANDLER_PORTS.inlet)],
  "follow-up": [world("handlers", HANDLER_PORTS.outlet), [-3.6, 0.9, -2.3], [-3.4, 1.0, -0.8], intake],
  "bus-out": [mast, [0.6, 3.3, -2.0], [0.8, 2.3, -4.3], world("bus", BUS_PORTS.inlet)],
  "bus-in": [world("bus", BUS_PORTS.outlet), [0.1, 2.5, -3.2], [-1.6, 2.2, -1.5], [-2.8, 1.35, -0.4], intake],
  "stream-plugins": [mast, [0.5, 3.1, 1.0], [0.9, 1.7, 2.9], world("plugins", PLUGIN_PORTS.inlet)],
  "stream-devtools": [mast, [2.4, 3.3, -0.2], [3.9, 2.8, 0.6], world("devtools", DEVTOOLS_PORTS.inlet)],
  state: [world("store", STORE_PORTS.state), [0.8, 2.2, 1.1], [-2.6, 2.0, 2.3], world("ui", HOOKS_PORTS.state)],
} as const satisfies Record<string, readonly Vec3[]>;

export type RouteId = keyof typeof ROUTES;
