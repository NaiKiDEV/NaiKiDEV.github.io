import { EdgesGeometry, LineSegments, Mesh, Quaternion, Vector3 } from "three";
import { ACCENT, lineMaterial, surfaceMaterial } from "../../scene/materials";
import type { Beat, BeatContext } from "../../scene/types";
import { keyGeometry, smooth } from "./draw";
import { world } from "./layout";
import { SHEET_ROW } from "./profiles";
import { SCREEN_FRAME } from "./sessions";
import { chat, hubControl, profileControl, resetChat } from "./state";
import { KEY_NAME, TEETH } from "./terminals";

const KEY_LOOP = { lift: 0.5, travel: 2.2, dock: 0.6, hold: 1.4 };
const KEY_PERIOD = KEY_LOOP.lift + KEY_LOOP.travel + KEY_LOOP.dock + KEY_LOOP.hold;
const MATCHED_ROW = 2;
const SLOW_SESSION = 3;
const FLOOD_RATE = 14;
const MEMORY_STEPS = [
  { at: 2.2, run: () => hubControl.current?.dropRoom(1) },
  { at: 5.2, run: () => hubControl.current?.wipe() },
  { at: 7.6, run: () => hubControl.current?.restoreRoom(1) },
] as const;
const MEMORY_PERIOD = 10;

function flyingKey(ctx: BeatContext): Mesh {
  const geometry = keyGeometry(TEETH[0]);
  const key = new Mesh(geometry, surfaceMaterial(0.9));
  key.castShadow = true;
  key.add(new LineSegments(new EdgesGeometry(geometry, 28), lineMaterial({ color: ACCENT, opacity: 1 })));
  key.scale.setScalar(2);
  ctx.add(key);
  return key;
}

export function keyBeat(ctx: BeatContext): Beat {
  const source = ctx.piece("ssh").getObjectByName(KEY_NAME(0));
  if (!source) throw new Error("ssh-chat: the first terminal has no key");
  const start = source.getWorldPosition(new Vector3());
  const startTurn = source.getWorldQuaternion(new Quaternion());
  const flat = new Quaternion();
  const turned = new Quaternion();
  const shaft = new Vector3(1, 0, 0);
  const row = new Vector3(...world("profiles", SHEET_ROW(MATCHED_ROW))).add(new Vector3(0.1, 0.4, 0));
  const lifted = start.clone().add(new Vector3(0, 0.6, 0));
  const above = row.clone().add(new Vector3(0, 0.6, 0));
  const key = flyingKey(ctx);
  const at = new Vector3();
  const travelEnd = KEY_LOOP.lift + KEY_LOOP.travel;
  const dockEnd = travelEnd + KEY_LOOP.dock;
  let t = ctx.reducedMotion ? dockEnd : 0;
  return {
    update(dt) {
      if (!ctx.reducedMotion) t = (t + dt) % KEY_PERIOD;
      if (t < KEY_LOOP.lift) at.lerpVectors(start, lifted, smooth(t / KEY_LOOP.lift));
      else if (t < travelEnd) {
        const s = smooth((t - KEY_LOOP.lift) / KEY_LOOP.travel);
        at.lerpVectors(lifted, above, s);
        at.y += Math.sin(s * Math.PI) * 0.8;
      } else at.lerpVectors(above, row, smooth((t - travelEnd) / KEY_LOOP.dock));
      key.position.copy(at);
      turned.setFromAxisAngle(shaft, (Math.PI / 2) * smooth((t - dockEnd) / 0.5));
      key.quaternion.slerpQuaternions(startTurn, flat, smooth(t / travelEnd)).multiply(turned);
      key.visible = t < KEY_PERIOD - 0.15;
      if (t >= dockEnd && t < dockEnd + 0.9) profileControl.current?.highlight(MATCHED_ROW);
    },
    dispose() {},
  };
}

export function slowBeat(ctx: BeatContext): Beat {
  chat.slowSession = SLOW_SESSION;
  ctx.setFlowRate("nudge", 3.2);
  ctx.setFlowRate("send", 3.2);
  const dims = ctx.dimensions();
  const frame = SCREEN_FRAME(SLOW_SESSION);
  const center = world("ui", frame.center);
  let fade = 0;
  return {
    update(dt) {
      fade = Math.min(fade + dt / 0.8, 1);
      dims.set(center, frame.w, frame.h, smooth(fade));
    },
    dispose() {
      chat.slowSession = -1;
      dims.dispose();
    },
  };
}

export function floodBeat(ctx: BeatContext): Beat {
  ctx.setFlowRate("key", FLOOD_RATE);
  return { update() {}, dispose() {} };
}

export function memoryBeat(ctx: BeatContext): Beat {
  ctx.setFlowRate("profile", 2.6);
  let t = 0;
  let done = 0;
  return {
    update(dt) {
      if (ctx.reducedMotion) return;
      t += dt;
      if (t >= MEMORY_PERIOD) {
        t -= MEMORY_PERIOD;
        done = 0;
      }
      while (done < MEMORY_STEPS.length && t >= MEMORY_STEPS[done].at) MEMORY_STEPS[done++].run();
    },
    dispose() {
      resetChat();
    },
  };
}
