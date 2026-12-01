import type { FlowSpec, SceneSpec } from "../scene/types";
import { causeBeat, errorsBeat, queueBeat, sealBeat } from "./commiq/beats";
import { busShape } from "./commiq/bus";
import { devtoolsShape } from "./commiq/devtools";
import { handlersShape } from "./commiq/handlers";
import { hooksShape } from "./commiq/hooks";
import { AT, resetRun } from "./commiq/layout";
import { pluginsShape } from "./commiq/plugins";
import { ROUTES, type RouteId } from "./commiq/routes";
import { storeShape } from "./commiq/store";

function flow(id: RouteId, from: string, to: string, kind: FlowSpec["kind"], rate: number, speed: number, label?: string): FlowSpec {
  return { id, from, to, kind, path: ROUTES[id], rate, speed, label };
}

export const scene: SceneSpec = {
  slug: "commiq",
  overview: { position: [8.6, 10.6, 15.4], target: [0.6, 0.5, -0.7] },
  chambers: [],
  preview: { device: "window", position: [5.6, 1.7, 0.7], rotationY: -0.3, tilt: 0.18, width: 4.4, hides: ["devtools"] },
  pieces: [
    { id: "ui", position: AT.ui, shape: hooksShape, inside: ["useQueue", "useSelector", "CommandHandle"] },
    { id: "store", position: AT.store, shape: storeShape, labelAt: [-1.7, 1.25, 0.6], inside: ["queue", "command handler", "frozen state", "stream", "onError"] },
    { id: "handlers", position: AT.handlers, shape: handlersShape },
    { id: "bus", position: AT.bus, shape: busShape, inside: ["payment", "fulfilment", "notification"] },
    { id: "plugins", position: AT.plugins, shape: pluginsShape, inside: ["sealed store", "effects", "otel", "persist"] },
    { id: "devtools", position: AT.devtools, shape: devtoolsShape, inside: ["timeline", "causality graph"] },
  ],
  flows: [
    flow("command", "ui", "store", "call", 0.9, 2.2, "commands"),
    flow("events", "store", "handlers", "event", 0.7, 2.6, "events"),
    flow("follow-up", "handlers", "store", "call", 0.45, 1.8, "queue() only"),
    flow("bus-out", "store", "bus", "event", 0.5, 2.6),
    flow("bus-in", "bus", "store", "call", 0.4, 2.2, "from other stores"),
    flow("stream-plugins", "store", "plugins", "event", 0.8, 2.4, "stream"),
    flow("stream-devtools", "store", "devtools", "event", 0.8, 2.6, "stream"),
    flow("state", "store", "ui", "event", 0.6, 2.8, "state"),
  ],
  chapters: [
    { decision: 0, flows: ["command", "follow-up", "events"], beat: "queue" },
    { decision: 1, flows: ["bus-out", "bus-in", "stream-devtools"], beat: "cause" },
    { decision: 2, flows: ["stream-plugins"], beat: "seal" },
    { decision: 3, view: [0.15, -0.7, -1], flows: ["command", "state", "stream-plugins"], beat: "errors" },
  ],
  resetBeats: resetRun,
  beats: {
    queue: queueBeat,
    cause: causeBeat,
    seal: sealBeat,
    errors: errorsBeat,
  },
};
