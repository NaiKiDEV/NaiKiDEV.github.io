import type { FlowSpec, SceneSpec } from "../../../scene/types";
import { traceBeat } from "./beats";
import { AT, LAYERED, only, without } from "./layout";
import { ROUTES, type RouteId } from "./routes";
import {
  apiShape,
  hookShape,
  httpShape,
  PLATE_LABEL,
  PORT_LABEL,
  plateShape,
  portShape,
  rulesShape,
  SERVER_LABEL,
  serverShape,
  stateShape,
  useCaseShape,
  viewsShape,
} from "./shapes";

function flow(id: RouteId, from: string, to: string, kind: FlowSpec["kind"], rate: number, speed: number): FlowSpec {
  return { id, from, to, kind, path: ROUTES[id], rate, speed };
}

const PLATES = ["presentation", "logic", "services"] as const;

export const scene: SceneSpec = {
  slug: "layered-frontend",
  overview: { position: [11, 10.5, 19], target: [0.6, 2.4, 1.0] },
  lamp: { position: [-4, 24, 10], target: [0.8, 0, 1], angle: 0.42 },
  chambers: [],
  show: LAYERED,
  pieces: [
    { id: "presentation", position: AT.presentation, shape: plateShape(AT.presentation[1]), labelAt: PLATE_LABEL },
    { id: "logic", position: AT.logic, shape: plateShape(AT.logic[1]), labelAt: PLATE_LABEL },
    { id: "services", position: AT.services, shape: plateShape(AT.services[1]), labelAt: PLATE_LABEL },
    { id: "views", position: AT.views, shape: viewsShape },
    { id: "hook", position: AT.hook, shape: hookShape },
    { id: "rules", position: AT.rules, shape: rulesShape },
    { id: "state", position: AT.state, shape: stateShape },
    { id: "usecase", position: AT.usecase, shape: useCaseShape },
    { id: "port", position: AT.port, shape: portShape, labelAt: PORT_LABEL },
    { id: "api", position: AT.api, shape: apiShape },
    { id: "http", position: AT.http, shape: httpShape },
    { id: "server", position: AT.server, shape: serverShape, labelAt: SERVER_LABEL, external: true },
  ],
  flows: [
    flow("click", "views", "hook", "call", 0.7, 2.2),
    flow("render", "hook", "views", "event", 0.6, 2.4),
    flow("hand", "hook", "state", "call", 0.7, 2.2),
    flow("publish", "state", "hook", "event", 0.6, 2.4),
    flow("run", "state", "usecase", "call", 0.65, 2.0),
    flow("result", "usecase", "state", "event", 0.55, 2.2),
    flow("rule", "usecase", "rules", "call", 0.6, 2.0),
    flow("verdict", "rules", "usecase", "event", 0.55, 2.2),
    flow("save", "usecase", "api", "call", 0.6, 2.2),
    flow("loaded", "api", "usecase", "event", 0.55, 2.4),
    flow("call", "api", "http", "call", 0.6, 2.0),
    flow("returned", "http", "api", "event", 0.55, 2.2),
    flow("request", "http", "server", "call", 0.6, 2.4),
    flow("reply", "server", "http", "event", 0.55, 2.4),
  ],
  chapters: [
    { decision: 0, show: only(...PLATES, "server") },
    { decision: 1, show: only(...PLATES, "views", "hook", "server"), flows: ["click", "render"] },
    { decision: 2, show: only(...PLATES, "views", "hook", "state", "server"), flows: ["hand", "publish"] },
    { decision: 3, show: without("rules", "port", "api", "http"), flows: ["hand", "publish", "run", "result"] },
    { decision: 4, show: without("port", "api", "http"), flows: ["rule", "verdict"] },
    { decision: 5, show: without("api", "http"), flows: ["run", "rule", "verdict"] },
    { decision: 6, flows: ["call", "returned", "request", "reply", "save", "loaded"] },
    { decision: 7, flows: ["save", "loaded"] },
    { decision: 8 },
    { decision: 9, beat: "trace" },
    { decision: 10 },
  ],
  beats: { trace: traceBeat },
};
