import { Group, Vector3 } from "three";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { boxAt, keyGeometry, merge, rectXY, rectXZ, seeded, wordsAlongX } from "./draw";

const YAW = 0.62;
const SPOTS: readonly Vec3[] = [
  [0, 0, -1.6],
  [0.45, 0, 0],
  [0, 0, 1.6],
];
export const TEETH: readonly (readonly number[])[] = [
  [0.06, 0.03, 0.08, 0.04],
  [0.04, 0.08, 0.03, 0.07],
];
const BODY = { w: 1.2, h: 0.84, d: 0.12, y: 0.26, z: -0.1 };
const FACE_Z = BODY.z + BODY.d / 2 + 0.003;
const SCREEN = { x0: -0.52, x1: 0.52, y0: 0.34, y1: 1.03 };
const ROW_STEP = 0.095;
const BLINK = 0.55;

export const TERMINAL_FLOWS = ["key", "key2", "guest"] as const;
export const KEY_NAME = (i: number): string => `terminal-key-${i}`;

function toPiece(spot: number, local: Vec3): Vec3 {
  const v = new Vector3(...local).applyAxisAngle(new Vector3(0, 1, 0), YAW).add(new Vector3(...SPOTS[spot]));
  return [v.x, v.y, v.z];
}

function screenLines(spot: number): number[] {
  const rand = seeded(17 + spot * 31);
  const out = rectXY(SCREEN.x0, SCREEN.y0, SCREEN.x1, SCREEN.y1, FACE_Z);
  const left = SCREEN.x0 + 0.06;
  out.push(left, SCREEN.y1 - 0.07, FACE_Z, left + 0.04, SCREEN.y1 - 0.07, FACE_Z);
  out.push(...wordsAlongX(left + 0.07, 0.42, SCREEN.y1 - 0.07, FACE_Z, rand));
  for (let row = 1; row < 6; row++) {
    const y = SCREEN.y1 - 0.07 - row * ROW_STEP;
    out.push(...wordsAlongX(left, 0.2 + rand() * 0.5, y, FACE_Z, rand));
  }
  return out;
}

function terminal(kit: Kit, spot: number): { lamp: { pulse(strength?: number): void }; cursor: Group } {
  const holder = new Group();
  holder.position.set(...SPOTS[spot]);
  holder.rotation.y = YAW;
  kit.group.add(holder);
  holder.add(
    kit.solid(
      merge([
        boxAt(0.5, 0.04, 0.32, 0, 0, BODY.z - 0.02),
        boxAt(0.08, BODY.y - 0.04, 0.05, 0, 0.04, BODY.z - 0.04),
        boxAt(BODY.w, BODY.h, BODY.d, 0, BODY.y, BODY.z),
      ]),
      { tone: 0.34 },
    ),
  );
  holder.add(kit.solid(boxAt(0.86, 0.035, 0.28, 0, 0, 0.32), { tone: 0.5 }));
  holder.add(kit.solid(boxAt(SCREEN.x1 - SCREEN.x0 + 0.04, SCREEN.y1 - SCREEN.y0 + 0.04, 0.012, 0, SCREEN.y0 - 0.02, FACE_Z - 0.008), { tone: 0.08, noEdges: true, castShadow: false }));
  holder.add(kit.lines(screenLines(spot), { opacity: 0.95 }));
  const cursor = new Group();
  cursor.add(kit.solid(boxAt(0.04, 0.055, 0.012, 0, 0, 0), { tone: 0.95, noEdges: true, castShadow: false }));
  cursor.position.set(SCREEN.x0 + 0.1, SCREEN.y1 - 0.1 - 5 * ROW_STEP, FACE_Z);
  holder.add(cursor);
  const teeth = TEETH[spot];
  if (teeth) {
    const key = kit.solid(keyGeometry(teeth), { tone: 0.86, at: [0.7, 0, 0.36], rotate: [0, -0.5, 0] });
    key.name = KEY_NAME(spot);
    holder.add(key);
    kit.inside("id_ed25519", toPiece(spot, [0.7, 0.06, 0.36]));
  } else {
    holder.add(kit.lines(rectXZ(0.48, 0.27, 0.92, 0.45, 0.004), { opacity: 0.55, dash: 0.05 }));
    kit.inside("no key: guest", toPiece(spot, [0.7, 0.06, 0.36]));
  }
  const lamp = kit.indicator(toPiece(spot, [BODY.w / 2 - 0.08, BODY.y + BODY.h - 0.07, FACE_Z + 0.004]), { size: 0.05 });
  return { lamp, cursor };
}

function build(kit: Kit): CustomBuild {
  const terminals = SPOTS.map((_, i) => terminal(kit, i));
  const typing = terminals.map(() => 0);
  kit.onDepart((flowId) => {
    const i = TERMINAL_FLOWS.indexOf(flowId as (typeof TERMINAL_FLOWS)[number]);
    if (i < 0) return;
    terminals[i].lamp.pulse(1);
    typing[i] = 0.6;
  });
  kit.animate((dt, time) => {
    terminals.forEach((t, i) => {
      typing[i] = Math.max(typing[i] - dt, 0);
      t.cursor.visible = typing[i] > 0 || kit.reducedMotion || Math.floor((time + i * 0.3) / BLINK) % 2 === 0;
    });
  });
  return { top: BODY.y + BODY.h };
}

export const terminalsShape: PieceShape = { kind: "custom", build };

export const TERMINAL_OUT: readonly Vec3[] = SPOTS.map((_, i) => toPiece(i, [BODY.w / 2 + 0.05, 0.55, BODY.z]));
