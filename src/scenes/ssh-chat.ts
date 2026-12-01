import type { SceneSpec, Vec3 } from "../scene/types";
import { floodBeat, keyBeat, memoryBeat, slowBeat } from "./ssh-chat/beats";
import { GATE_OUT, GATE_UP, gateShape, LANE_IN } from "./ssh-chat/gate";
import { HUB_IN, HUB_NAMES, HUB_NUDGE, hubShape } from "./ssh-chat/hub";
import { AT, world } from "./ssh-chat/layout";
import { PROFILES_FROM_HUB, PROFILES_FROM_SERVER, profilesShape } from "./ssh-chat/profiles";
import { SESSIONS_BUS, SESSIONS_IN, SESSIONS_SEND, sessionsShape } from "./ssh-chat/sessions";
import { resetChat } from "./ssh-chat/state";
import { TERMINAL_OUT, terminalsShape } from "./ssh-chat/terminals";

function arc(from: Vec3, to: Vec3, lift: number, lead = 0): Vec3[] {
  const mid: Vec3 = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2 + lift, (from[2] + to[2]) / 2];
  return lead > 0 ? [from, mid, [to[0] - lead, to[1], to[2]], to] : [from, mid, to];
}

const lane = (i: number): Vec3[] => arc(world("ssh", TERMINAL_OUT[i]), world("server", LANE_IN[i]), 0.35, 0.45);

export const scene: SceneSpec = {
  slug: "ssh-chat",
  overview: { position: [2.4, 11.5, 15.5], target: [-2.2, 0.5, -0.5] },
  chambers: [],
  preview: { device: "window", position: [0.6, 2.3, 1.2], tilt: 0.12, width: 4.4, hides: ["ui"] },
  pieces: [
    { id: "ssh", position: AT.ssh, external: true, shape: terminalsShape, labelAt: [-0.4, 1.35, -1.6], inside: ["id_ed25519", "id_ed25519", "no key: guest"] },
    { id: "server", position: AT.server, shape: gateShape, labelAt: [-0.2, 1.45, 1.2], inside: ["1 per 2 s, burst 5", "key to fingerprint", "500 x 300 max"] },
    { id: "ui", position: AT.ui, shape: sessionsShape, labelAt: [-1.4, 1.55, -0.4], inside: ["session 1", "session 2", "session 3", "session 4", "one-slot channel"] },
    { id: "hub", position: AT.hub, shape: hubShape, labelAt: [0, 1.75, 0], inside: ["one lock", "public", "unlisted room", "names"] },
    { id: "profiles", position: AT.profiles, shape: profilesShape, labelAt: [-0.6, 0.55, -0.6], inside: ["profiles.json", ".profiles-*.tmp", "version"] },
  ],
  flows: [
    { id: "key", from: "ssh", to: "server", kind: "call", path: lane(0), rate: 0.4, speed: 2.2, label: "public key" },
    { id: "key2", from: "ssh", to: "server", kind: "call", path: lane(1), rate: 0.3, speed: 2.2 },
    { id: "guest", from: "ssh", to: "server", kind: "call", path: lane(2), rate: 0.25, speed: 2.2, label: "no key: guest" },
    { id: "session", from: "server", to: "ui", kind: "call", path: arc(world("server", GATE_OUT), world("ui", SESSIONS_IN), 0.2), rate: 0.6, speed: 2.0 },
    { id: "profile", from: "server", to: "profiles", kind: "call", path: arc(world("server", GATE_UP), world("profiles", PROFILES_FROM_SERVER), 0.9), rate: 0.45, speed: 2.4, label: "load, save" },
    { id: "send", from: "ui", to: "hub", kind: "call", path: arc(world("ui", SESSIONS_SEND), world("hub", HUB_IN), 0.35), rate: 0.9, speed: 2.2, label: "send" },
    { id: "nudge", from: "hub", to: "ui", kind: "event", path: arc(world("hub", HUB_NUDGE), world("ui", SESSIONS_BUS), 0.5), rate: 0.9, speed: 2.6, label: "nudge" },
    {
      id: "owner",
      from: "hub",
      to: "profiles",
      kind: "call",
      path: arc(world("hub", HUB_NAMES), world("profiles", PROFILES_FROM_HUB), 0.6),
      rate: 0.35,
      speed: 2.6,
      label: "name owner",
    },
  ],
  chapters: [
    { decision: 0, shot: { position: [-1.2, 10.5, 11.5], target: [-4.6, 0.4, -0.6] }, flows: ["key", "key2", "guest", "profile", "owner"], beat: "key" },
    { decision: 1, shot: { position: [4.2, 5.0, 9.6], target: [1.7, 0.9, -0.3] }, flows: ["send", "nudge"], beat: "slow" },
    { decision: 2, shot: { position: [-2.4, 6.6, 9.6], target: [-5.7, 0.4, 0.9] }, flows: ["key", "key2", "guest", "session"], beat: "flood" },
    { decision: 3, shot: { position: [1.8, 9.6, 7.6], target: [-0.3, 0.4, -2.8] }, flows: ["send", "owner", "profile"], beat: "memory" },
  ],
  resetBeats: resetChat,
  beats: {
    key: keyBeat,
    slow: slowBeat,
    flood: floodBeat,
    memory: memoryBeat,
  },
};
