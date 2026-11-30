import { BoxGeometry, EdgesGeometry, LineSegments, Mesh, Vector3 } from "three";
import { ACCENT, lineMaterial, surfaceMaterial } from "../../scene/materials";
import type { Beat, BeatContext, Rect } from "../../scene/types";
import { AT, BROWSER_TILE, LAYOUT } from "./layout";
import { FRONT_VIEW } from "./native";
import { panelsView } from "./panels";

export function layoutBeat(ctx: BeatContext): Beat {
  const steps: { tiles: Rect[]; fade: number[] }[] = [
    { tiles: [...LAYOUT], fade: [1, 1, 1, 1] },
    { tiles: [LAYOUT[0], LAYOUT[1], { x: 0, y: 0, w: 1, h: 0.45 }, { x: 0.99, y: 0.2, w: 0.01, h: 0.05 }], fade: [1, 1, 1, 0] },
    { tiles: [{ x: 0, y: 0.45, w: 1, h: 0.55 }, { x: 0.99, y: 0.7, w: 0.01, h: 0.05 }, { x: 0, y: 0, w: 1, h: 0.45 }, { x: 0.99, y: 0.2, w: 0.01, h: 0.05 }], fade: [1, 0, 1, 0] },
    { tiles: [LAYOUT[0], LAYOUT[1], { x: 0, y: 0, w: 1, h: 0.45 }, { x: 0.99, y: 0.2, w: 0.01, h: 0.05 }], fade: [1, 1, 1, 0] },
  ];
  const STEP = 2.4;
  let t = 0;
  let index = -1;
  return {
    update(dt) {
      t += dt;
      const next = ctx.reducedMotion ? 1 : Math.floor(t / STEP) % steps.length;
      if (next === index) return;
      index = next;
      ctx.setTiles("panels", steps[index].tiles, steps[index].fade);
      ctx.setFlowRate("commands", index === 1 || index === 2 ? 2.5 : 1);
    },
    dispose() {
      ctx.setTiles("panels", LAYOUT);
    },
  };
}

export function viewsBeat(ctx: BeatContext): Beat {
  panelsView.browser = true;
  const sheetGeometry = new BoxGeometry(1, 1, 0.05);
  const sheet = new Mesh(sheetGeometry, surfaceMaterial(0.78));
  sheet.castShadow = true;
  sheet.add(new LineSegments(new EdgesGeometry(sheetGeometry), lineMaterial({ color: ACCENT, opacity: 1 })));
  const start = new Vector3(AT.native[0] + FRONT_VIEW.at[0], AT.native[1] + FRONT_VIEW.at[1], AT.native[2] + FRONT_VIEW.at[2] + 0.06);
  const lift = new Vector3(start.x, 3.2, start.z);
  const START_SIZE = { w: FRONT_VIEW.w, h: FRONT_VIEW.h };
  sheet.position.copy(start);
  sheet.scale.set(START_SIZE.w, START_SIZE.h, 1);
  ctx.add(sheet);
  const dims = ctx.dimensions();
  const at = new Vector3();
  const path = new Vector3();
  const tiles: Rect[] = LAYOUT.map((r) => ({ ...r }));
  let t = 0;
  let travel = ctx.reducedMotion ? 1 : 0;
  let lastRatio = -1;
  return {
    update(dt) {
      t += dt;
      const r = ctx.reducedMotion ? 0.44 : 0.5 - 0.14 * (0.5 - 0.5 * Math.cos(t * 0.9));
      if (Math.abs(r - lastRatio) > 1e-4) {
        lastRatio = r;
        tiles[0].w = r;
        tiles[1].x = r;
        tiles[1].w = 1 - r;
        ctx.setTiles("panels", tiles);
      }
      const frame = ctx.tileFrame("panels", BROWSER_TILE);
      travel = Math.min(travel + dt / 2.2, 1);
      const e = travel * travel * (3 - 2 * travel);
      at.set(frame.center[0], frame.center[1], frame.center[2] + 0.06);
      if (e < 0.5) path.lerpVectors(start, lift, e * 2);
      else path.lerpVectors(lift, at, (e - 0.5) * 2);
      const follow = travel < 1 ? 1 : 1 - Math.exp(-dt * 5);
      sheet.position.lerp(path, follow);
      sheet.scale.x += (frame.w * e + START_SIZE.w * (1 - e) - sheet.scale.x) * follow;
      sheet.scale.y += (frame.h * e + START_SIZE.h * (1 - e) - sheet.scale.y) * follow;
      dims.set(frame.center, frame.w, frame.h, e);
    },
    dispose() {
      panelsView.browser = false;
      dims.dispose();
      ctx.setTiles("panels", LAYOUT);
    },
  };
}

export function firehoseBeat(ctx: BeatContext): Beat {
  ctx.setFlowRate("pty", 4);
  ctx.setFlowRate("ipc", 0.4);
  return { update() {}, dispose() {} };
}

export function runtimeBeat(ctx: BeatContext): Beat {
  const native = ctx.piece("native");
  const base = native.position.y;
  let t = 0;
  return {
    update(dt) {
      t = Math.min(t + dt / 1.2, 1);
      native.position.y = base + 0.9 * t * t * (3 - 2 * t);
    },
    dispose() {
      native.position.y = base;
    },
  };
}
