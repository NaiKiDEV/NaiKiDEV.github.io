import { CylinderGeometry, type BufferGeometry } from "three";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { boxAt, merge, notchedPlate, seeded, type Lamp } from "./draw";
import { shared } from "./layout";

export const REACT_TURN = -0.42;
export const BOARD = { t: 0.12, h: 2.5, d: 3.4, foot: 0.1 };
const FACE = BOARD.t / 2;
const SOCKET = { w: 0.3, h: 0.26, notch: 0.07, depth: 0.06, pitch: 0.46 };
const ROWS = [1.55, 1.08, 0.61];
const COLUMNS = 6;
const COMPONENTS = 17;
const HOOK_Y = 2.08;
const HOOKS = [-1.05, 0, 1.05];
const HOOK_R = 0.14;

export const REACT_PORTS = {
  transition: [FACE + 0.12, HOOK_Y, HOOKS[0]] as Vec3,
  actions: [FACE + 0.12, HOOK_Y, HOOKS[1]] as Vec3,
  classes: [FACE + 0.1, ROWS[1], 0.92] as Vec3,
  showcase: [-FACE - 0.08, 1.7, -0.95] as Vec3,
  game: [-FACE - 0.08, 1.15, 0.95] as Vec3,
};

export function socketLocal(index: number): Vec3 {
  const spot = socketSpots()[index] ?? { y: 0, z: 0 };
  return [FACE + SOCKET.depth + 0.03, spot.y, spot.z];
}

function socketSpots(): { y: number; z: number }[] {
  const z0 = -((COLUMNS - 1) * SOCKET.pitch) / 2;
  return Array.from({ length: COMPONENTS }, (_, i) => ({ y: ROWS[Math.floor(i / COLUMNS)], z: z0 + (i % COLUMNS) * SOCKET.pitch }));
}

function facingX(g: BufferGeometry, x: number, y: number, z: number): BufferGeometry {
  return g.rotateY(Math.PI / 2).translate(x, y, z);
}

function boardGeometry(): BufferGeometry {
  const { t, h, d, foot } = BOARD;
  return merge([
    boxAt(t + 0.34, foot, d + 0.12, 0, 0, 0),
    boxAt(t, h - foot, d, 0, foot, 0),
    boxAt(t + 0.06, 0.06, d + 0.04, 0, h - 0.06, 0),
  ]);
}

function hookGeometry(): BufferGeometry {
  return merge(HOOKS.map((z) => new CylinderGeometry(HOOK_R, HOOK_R, 0.09, 28).rotateZ(Math.PI / 2).translate(FACE + 0.045, HOOK_Y, z)));
}

function faceLines(): number[] {
  const x = FACE + 0.002;
  const { h, d } = BOARD;
  const [z0, z1] = [-d / 2 + 0.12, d / 2 - 0.12];
  const out: number[] = [];
  const loop = (ya: number, yb: number): void => {
    out.push(x, ya, z0, x, ya, z1, x, ya, z1, x, yb, z1, x, yb, z1, x, yb, z0, x, yb, z0, x, ya, z0);
  };
  loop(0.28, 1.86);
  loop(1.86 + 0.06, h - 0.16);
  return out;
}

function build(kit: Kit): CustomBuild {
  kit.group.rotation.y = REACT_TURN;
  kit.solid(boardGeometry(), { tone: 0.56 });
  kit.lines(faceLines(), { opacity: 0.4 });
  const spots = socketSpots();
  kit.solid(merge(spots.map((p) => facingX(notchedPlate(SOCKET.w, SOCKET.h, SOCKET.notch, SOCKET.depth), FACE + SOCKET.depth / 2, p.y, p.z))), { tone: 0.72, edgeAngle: 40 });
  kit.solid(merge(spots.map((p) => boxAt(0.012, 0.1, 0.16, FACE + SOCKET.depth + 0.004, p.y - 0.05, p.z))), { tone: 0.06, noEdges: true, castShadow: false });
  kit.solid(hookGeometry(), { tone: 0.66, edgeAngle: 40 });
  kit.solid(merge([boxAt(0.1, 0.16, 0.24, -FACE - 0.05, REACT_PORTS.showcase[1] - 0.08, REACT_PORTS.showcase[2]), boxAt(0.1, 0.16, 0.24, -FACE - 0.05, REACT_PORTS.game[1] - 0.08, REACT_PORTS.game[2])]), { tone: 0.66 });

  const sockets: Lamp[] = spots.map((p) => kit.indicator([FACE + SOCKET.depth + 0.03, p.y + 0.06, p.z], { size: 0.045 }));
  const hooks: Lamp[] = HOOKS.map((z) => kit.indicator([FACE + 0.11, HOOK_Y, z], { size: 0.06 }));
  const inlets: Lamp[] = [kit.indicator([-FACE - 0.12, REACT_PORTS.showcase[1], REACT_PORTS.showcase[2]], { size: 0.05 }), kit.indicator([-FACE - 0.12, REACT_PORTS.game[1], REACT_PORTS.game[2]], { size: 0.05 })];

  kit.inside("17 components", [FACE + 0.1, ROWS[0] + 0.3, 0]);
  kit.inside("wipe", [FACE + 0.1, HOOK_Y + 0.22, HOOKS[0]]);
  kit.inside("menus", [FACE + 0.1, HOOK_Y + 0.22, HOOKS[1]]);
  kit.inside("dialogue", [FACE + 0.1, HOOK_Y + 0.22, HOOKS[2]]);

  const rand = seeded(17);
  kit.onDepart((flowId) => {
    if (flowId === "transition") hooks[0].pulse(1);
    else if (flowId === "actions") hooks[1].pulse(1);
    else if (flowId === "classes") {
      const index = Math.floor(rand() * COMPONENTS);
      sockets[index].pulse(1);
      shared.classQueue.push(index);
      if (shared.classQueue.length > 12) shared.classQueue.shift();
    }
  });
  kit.onArrive((flowId) => {
    if (flowId === "render") inlets[0].pulse(0.9);
    if (flowId === "snapshots") {
      inlets[1].pulse(0.9);
      sockets[Math.floor(rand() * COMPONENTS)].pulse(0.5);
    }
  });
  let typing = 0;
  kit.animate((dt) => {
    if (shared.pair >= 0) sockets[shared.pair]?.pulse(1);
    typing += dt;
    if (typing > 1.6) {
      typing = 0;
      hooks[2].pulse(0.6);
    }
  });
  return { top: BOARD.h };
}

export const reactShape: PieceShape = { kind: "custom", build };
