import type { SceneSpec, Vec3 } from "../scene/types";
import { cancelShape } from "./ts-ctx/cancel";
import { capBeat } from "./ts-ctx/chart";
import { consumersShape } from "./ts-ctx/consumers";
import { keysBeat } from "./ts-ctx/keys";
import { world } from "./ts-ctx/layout";
import { listenersBeat } from "./ts-ctx/listeners";
import { FLOW_PATHS } from "./ts-ctx/paths";
import { reasonsBeat } from "./ts-ctx/reasons";
import { rootShape } from "./ts-ctx/root";
import { resetState } from "./ts-ctx/state";
import { terraces } from "./ts-ctx/terrace";
import { budgetShape, stepShape } from "./ts-ctx/timer";
import { valueShape } from "./ts-ctx/value";

const UNIT_LABEL: Vec3 = [-1.15, 0.12, 0.85];

export const scene: SceneSpec = {
  slug: "ts-ctx",
  overview: { position: [-9.2, 14.5, 14.5], target: [2.2, 0.6, 0.4] },
  lamp: { position: [-2, 22, 4], target: [-0.5, 0, 1], angle: 0.6 },
  chambers: [],
  preview: { device: "window", position: [-6.0, 1.6, 2.2], rotationY: 0.35, tilt: 0.15, width: 4.4 },
  pieces: [
    { id: "bg", position: world("bg", [0, 0, 0]), shape: rootShape, labelAt: [0, 1.35, 0], inside: ["signal that never aborts", "no values"] },
    { id: "value", position: world("value", [0, 0, 0]), shape: valueShape, labelAt: [-0.2, 1.35, 0], inside: ["requestId key", "value", "parent's signal"] },
    { id: "timeout", position: world("timeout", [0, 0, 0]), shape: budgetShape, labelAt: UNIT_LABEL, inside: ["AbortController", "timer, 8 s", "parent listener"] },
    { id: "cancel", position: world("cancel", [0, 0, 0]), shape: cancelShape, labelAt: UNIT_LABEL, inside: ["AbortController", "cancel()", "parent listener"] },
    { id: "step", position: world("step", [0, 0, 0]), shape: stepShape, labelAt: UNIT_LABEL, inside: ["AbortController", "parent's deadline", "parent listener"] },
    { id: "apis", position: world("apis", [0, 0, 0]), shape: consumersShape, external: true, inside: ["addEventListener", "fetch", "pipeline"] },
  ],
  flows: [
    { id: "derive", from: "bg", to: "value", kind: "call", path: FLOW_PATHS.derive, rate: 0.45, speed: 2.2, label: "derive" },
    { id: "derive-timeout", from: "value", to: "timeout", kind: "call", path: FLOW_PATHS.deriveTimeout, rate: 0.45, speed: 2.2 },
    { id: "derive-cancel", from: "value", to: "cancel", kind: "call", path: FLOW_PATHS.deriveCancel, rate: 0.35, speed: 2.2 },
    { id: "deadline", from: "timeout", to: "step", kind: "event", path: FLOW_PATHS.deadline, rate: 0.26, speed: 1.8, label: "abort" },
    { id: "fetch", from: "step", to: "apis", kind: "event", path: FLOW_PATHS.fetch, rate: 0.26, speed: 2.0, label: "ctx.signal" },
    { id: "manual", from: "cancel", to: "apis", kind: "event", path: FLOW_PATHS.manual, rate: 0.18, speed: 2.0 },
    { id: "lookup", from: "step", to: "value", kind: "call", path: FLOW_PATHS.lookup, rate: 0.3, speed: 3.0, label: "ctx.value(key)" },
  ],
  chapters: [
    { decision: 0, shot: { position: [-8.6, 7.4, 7.6], target: [-2.2, 0.7, 0.9] }, flows: ["deadline", "fetch", "manual"], beat: "listeners" },
    { decision: 1, shot: { position: [-10.8, 6.2, 4.8], target: [-0.6, 1.6, 1.3] }, flows: ["deadline"], beat: "cap" },
    { decision: 2, view: [0.62, -0.55, -0.56], flows: ["lookup", "derive"], beat: "keys" },
    { decision: 3, view: [0.4, -0.72, -0.57], flows: ["deadline", "fetch", "manual"], beat: "reasons" },
  ],
  ambient: terraces,
  resetBeats: resetState,
  beats: {
    listeners: listenersBeat,
    cap: capBeat,
    keys: keysBeat,
    reasons: reasonsBeat,
  },
};
