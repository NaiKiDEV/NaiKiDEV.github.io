import type { SceneSpec, Vec3 } from "../scene/types";
import { framesBeat, harvestBeat, pairBeat, sweepBeat } from "./gdui/beats";
import { turnY } from "./gdui/draw";
import { gameShape, GAME_PORTS } from "./gdui/game";
import { halftoneShape, HALFTONE_PORTS } from "./gdui/halftone";
import { AT, CORE, resetShared, world } from "./gdui/layout";
import { logicShape, LOGIC_PORTS } from "./gdui/logic";
import { REACT_PORTS, REACT_TURN, reactShape } from "./gdui/react";
import { showcaseShape, SHOWCASE_PORTS, SHOWCASE_TURN } from "./gdui/showcase";
import { skinsShape, SKINS_PORTS } from "./gdui/skins";
import { tokensShape, TOKENS_PORTS } from "./gdui/tokens";

function turned(piece: "react" | "showcase", local: Vec3): Vec3 {
  const angle = piece === "react" ? REACT_TURN : SHOWCASE_TURN;
  const [x, y, z] = turnY(local, angle);
  return [AT[piece][0] + x, AT[piece][1] + y, AT[piece][2] + z];
}

const reactPort = (name: keyof typeof REACT_PORTS): Vec3 => turned("react", REACT_PORTS[name]);

export const scene: SceneSpec = {
  slug: "gdui",
  overview: { position: [8.2, 12.5, 19], target: [0.3, 0.5, 0.5] },
  chambers: [{ id: "core", label: "@gdui/core", center: CORE.center, size: CORE.size }],
  preview: { device: "window", position: [-6.3, 1.75, 0.5], rotationY: 0.22, tilt: 0.16, width: 4.4, hides: ["showcase", "game"] },
  pieces: [
    { id: "showcase", position: AT.showcase, shape: showcaseShape, labelAt: [-1.2, 2.45, -0.6], inside: ["Tokens", "Components", "Playground", "Title demo"] },
    { id: "game", position: AT.game, shape: gameShape, labelAt: [-1.45, 1.95, -1.0], inside: ["Canvas 2D arena", "HUD", "game store"] },
    { id: "react", position: AT.react, shape: reactShape, labelAt: [0, 2.85, -0.6], inside: ["17 components", "useMenuNavigation", "useTypewriter", "useScreenTransition", "HalftoneWipeProvider"] },
    { id: "logic", position: AT.logic, shape: logicShape, labelAt: [-0.4, 2.2, -0.3], inside: ["menuReducer", "typewriter"] },
    { id: "halftone", position: AT.halftone, shape: halftoneShape, labelAt: [2.3, 1.25, 0.3], inside: ["ramp generator", "ramp cache", "wipe", "reveal", "halftone image"] },
    { id: "tokens", position: AT.tokens, shape: tokensShape, labelAt: [-0.6, 0.95, 0.4], inside: ["colour", "type", "notch", "motion", "z-layers", "Tailwind bridge"] },
    { id: "skins", position: AT.skins, shape: skinsShape, labelAt: [0.6, 1.75, -0.6], inside: ["button", "panel", "meter", "menu", "card", "skill tree", "stat chip", "banner"] },
  ],
  flows: [
    {
      id: "render",
      from: "showcase",
      to: "react",
      kind: "call",
      path: [turned("showcase", SHOWCASE_PORTS.render), [-4.0, 1.4, -1.6], [-3.1, 1.7, -1.1], reactPort("showcase")],
      rate: 0.6,
      speed: 1.8,
    },
    {
      id: "snapshots",
      from: "game",
      to: "react",
      kind: "event",
      path: [world("game", GAME_PORTS.snapshots), [-4.1, 1.3, 2.7], [-3.6, 1.3, 1.4], reactPort("game")],
      rate: 1.2,
      speed: 2.2,
      label: "HUD snapshots",
    },
    {
      id: "actions",
      from: "react",
      to: "logic",
      kind: "call",
      path: [reactPort("actions"), [-1.6, 2.1, -0.6], [-0.9, 1.5, -1.6], world("logic", LOGIC_PORTS.actions)],
      rate: 0.9,
      speed: 2.0,
      label: "menu actions",
    },
    {
      id: "transition",
      from: "react",
      to: "halftone",
      kind: "call",
      path: [reactPort("transition"), [-1.0, 2.8, -0.9], [1.5, 2.6, -1.4], [2.3, 1.6, -1.8], world("halftone", HALFTONE_PORTS.transition)],
      rate: 0.3,
      speed: 2.6,
      label: "transition()",
    },
    {
      id: "classes",
      from: "react",
      to: "skins",
      kind: "call",
      path: [reactPort("classes"), [-1.6, 1.3, 1.25], [1.0, 1.75, 1.15], [3.0, 1.75, 1.35], world("skins", SKINS_PORTS.classes)],
      rate: 1.2,
      speed: 2.4,
      label: "class names",
    },
    {
      id: "vars",
      from: "tokens",
      to: "skins",
      kind: "call",
      path: [world("tokens", TOKENS_PORTS.vars), [2.6, 0.55, 2.6], world("skins", SKINS_PORTS.vars)],
      rate: 1.0,
      speed: 1.4,
      label: "var(--gdui-*)",
    },
    {
      id: "ink",
      from: "tokens",
      to: "halftone",
      kind: "call",
      path: [world("tokens", TOKENS_PORTS.ink), [1.9, 0.7, 0.2], world("halftone", HALFTONE_PORTS.ink)],
      rate: 0.35,
      speed: 1.4,
    },
  ],
  chapters: [
    { decision: 0, shot: { position: [4.0, 9.5, 14.5], target: [0.6, 0.9, -0.1] }, flows: ["actions", "classes"], beat: "pair" },
    { decision: 1, shot: { position: [1.6, 4.6, 4.6], target: [4.3, 0.75, -1.9] }, flows: ["transition"], beat: "sweep" },
    { decision: 2, shot: { position: [0.2, 11.5, 18.0], target: [0.0, 1.0, 0.9] }, flows: ["snapshots", "classes"], beat: "harvest" },
    { decision: 3, shot: { position: [-3.4, 6.6, 10.8], target: [-4.2, 0.9, 1.9] }, flows: ["snapshots"], beat: "frames" },
  ],
  resetBeats: resetShared,
  beats: {
    pair: pairBeat,
    sweep: sweepBeat,
    harvest: harvestBeat,
    frames: framesBeat,
  },
};
