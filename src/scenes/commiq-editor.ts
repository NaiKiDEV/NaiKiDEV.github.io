import type { SceneSpec, Vec3 } from "../scene/types";
import { firehoseBeat, layoutBeat, runtimeBeat, viewsBeat } from "./commiq-editor/beats";
import { AT, PORTS, TRAY, world } from "./commiq-editor/layout";
import { mainShape } from "./commiq-editor/main";
import { MCP_SLOTS, MCP_UPLINKS, mcpLanding, mcpShape } from "./commiq-editor/mcp";
import { NATIVE_INLET, NATIVE_PTY, nativeShape } from "./commiq-editor/native";
import { panelsShape, panelsView } from "./commiq-editor/panels";
import { preloadShape } from "./commiq-editor/preload";
import { STORES_INTAKE, storesShape } from "./commiq-editor/stores";
import { XTERM_SOCKET, xtermShape } from "./commiq-editor/xterm";

const port = (name: keyof typeof PORTS): Vec3 => [AT.preload[0], PORTS[name][0], PORTS[name][1]];

function mcpRoute(flowId: string): Vec3[] {
  const from = world("mcp", MCP_UPLINKS[flowId]);
  const to = mcpLanding(MCP_SLOTS[flowId]);
  const mid: Vec3 = [from[0] + (to[0] - from[0]) * 0.5, from[1] + (to[1] - from[1]) * 0.45, from[2] + (to[2] - from[2]) * 0.5];
  return [from, mid, [to[0], to[1] + 0.9, to[2] - 0.45], to];
}

export const scene: SceneSpec = {
  slug: "commiq-editor",
  overview: { position: [9, 14, 22], target: [-0.6, 0.9, -1.3] },
  chambers: [
    { id: "renderer", label: "Renderer", center: [-4.6, 1.75, 0], size: [7.6, 3.5, 7.2] },
    { id: "main-process", label: "Main process", center: [3.6, 1.75, 0], size: [7.2, 3.5, 7.2] },
  ],
  trays: [TRAY],
  preview: { device: "window", position: [-4.8, 1.66, -2.1], tilt: 0.2, width: 4.6, hides: ["panels", "stores"] },
  pieces: [
    {
      id: "panels",
      position: AT.panels,
      shape: panelsShape,
      inside: ["terminal", "browser", "http", "db", "mock server", "boards", "whiteboard", "notes"],
    },
    {
      id: "stores",
      position: AT.stores,
      shape: storesShape,
      inside: ["workspace", "terminal", "browser"],
    },
    {
      id: "xterm",
      position: AT.xterm,
      shape: xtermShape,
    },
    {
      id: "preload",
      position: AT.preload,
      shape: preloadShape,
      labelAt: [0, 3.85, 0],
      inside: ["terminal", "browser", "db", "http", "docker", "k8s", "ssh", "boards"],
    },
    {
      id: "main",
      position: AT.main,
      shape: mainShape,
      inside: ["docker", "whiteboard", "boards", "mock-server", "ssh", "k8s", "browser", "db"],
    },
    {
      id: "native",
      position: AT.native,
      shape: nativeShape,
      labelAt: [-3.85, 0.85, 2.3],
    },
    {
      id: "mcp",
      position: AT.mcp,
      external: true,
      shape: mcpShape,
      labelAt: [-4.6, 1.0, -0.3],
    },
  ],
  flows: [
    {
      id: "commands",
      from: "panels",
      to: "stores",
      kind: "call",
      path: [[-3.95, 0.75, -2.0], [-3.75, 1.75, -1.1], world("stores", STORES_INTAKE)],
      rate: 1.2,
      speed: 2.0,
      label: "commands",
    },
    {
      id: "ipc",
      from: "stores",
      to: "main",
      kind: "call",
      path: [[-3.85, 0.78, 0.9], [-2.2, 1.05, 0.6], port("ipc"), [1.0, 1.15, 0.0], [1.72, 1.05, -0.3]],
      rate: 1.1,
      speed: 2.6,
      label: "IPC",
    },
    {
      id: "pty",
      from: "native",
      to: "xterm",
      kind: "stream",
      path: [world("native", NATIVE_PTY), [1.0, -0.38, 2.05], [0.62, 0.3, 2.35], port("pty"), [-1.15, 0.45, 2.7], world("xterm", XTERM_SOCKET)],
      rate: 36,
      speed: 3.2,
      label: "terminal:data",
    },
    {
      id: "native-call",
      from: "main",
      to: "native",
      kind: "call",
      path: [[3.0, 0.25, 0.68], [2.9, 0.2, 1.05], [2.75, -0.2, 1.32], world("native", NATIVE_INLET)],
      rate: 0.8,
      speed: 1.4,
    },
    {
      id: "mcp-in",
      from: "mcp",
      to: "main",
      kind: "event",
      path: mcpRoute("mcp-in"),
      rate: 0.3,
      speed: 3.0,
      label: "MCP over HTTP",
    },
    { id: "mcp-boards", from: "mcp", to: "main", kind: "event", path: mcpRoute("mcp-boards"), rate: 0.4, speed: 3.0 },
    { id: "mcp-whiteboard", from: "mcp", to: "main", kind: "event", path: mcpRoute("mcp-whiteboard"), rate: 0.3, speed: 3.0 },
    {
      id: "push",
      from: "main",
      to: "panels",
      kind: "event",
      path: [[2.2, 1.93, -1.3], [1.0, 2.7, -1.9], port("push"), [-1.4, 2.45, -2.2], [-1.98, 2.1, -2.4]],
      rate: 0.8,
      speed: 3.0,
      label: "pushed changes",
    },
    {
      id: "bounds",
      from: "panels",
      to: "main",
      kind: "call",
      path: [[-1.98, 1.45, -2.4], [-1.3, 1.75, -1.45], port("bounds"), [0.9, 1.6, -0.9], [1.72, 1.35, -0.9]],
      rate: 0.45,
      speed: 2.4,
      label: "browser:setBounds",
    },
  ],
  chapters: [
    { decision: 0, shot: { position: [12, 10, 19], target: [2.6, 0.2, 0] }, flows: ["native-call", "ipc"], beat: "runtime" },
    { decision: 1, shot: { position: [4, 9, 18], target: [-1.8, 0.6, 1.2] }, flows: ["pty", "ipc"], beat: "firehose" },
    { decision: 2, shot: { position: [4.6, 8.8, 20.7], target: [-0.4, 0.9, 0.0] }, flows: ["bounds"], beat: "views" },
    { decision: 3, shot: { position: [-2.5, 7, 15.5], target: [-4.8, 1.4, -1.6] }, flows: ["commands"], beat: "layout" },
  ],
  resetBeats: () => {
    panelsView.browser = false;
  },
  beats: {
    runtime: runtimeBeat,
    firehose: firehoseBeat,
    views: viewsBeat,
    layout: layoutBeat,
  },
};
