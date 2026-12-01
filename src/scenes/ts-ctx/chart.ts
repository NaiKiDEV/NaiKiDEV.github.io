import { BoxGeometry, Group } from "three";
import type { Beat, BeatContext, Vec3 } from "../../scene/types";
import { smooth } from "./draw";
import { ASKED_SECONDS, BUDGET_SECONDS, DIAL_SECONDS } from "./layout";
import { prop, strokes } from "./props";
import { clock } from "./state";

const CHART_AT: Vec3 = [0.4, 3.4, 1.7];
const CHART_FACING = -1.3;
const SIZE = { w: 3.6, h: 1.45 };
const SCALE = 0.24;
const T0 = -1.45;
const ROW = { parent: 0.3, child: -0.12, axis: -0.5, top: 0.52 };
const BAR_H = 0.2;
const GROW = 0.9;

const at = (seconds: number): number => T0 + seconds * SCALE;

function axis(): number[] {
  const out = [at(0), ROW.axis, 0, at(DIAL_SECONDS), ROW.axis, 0];
  for (let s = 0; s <= DIAL_SECONDS; s++) out.push(at(s), ROW.axis, 0, at(s), ROW.axis - (s % 4 === 0 ? 0.09 : 0.05), 0);
  return out;
}

function treeBracket(): number[] {
  const x = T0 - 0.22;
  return [x, ROW.parent, 0, T0 - 0.06, ROW.parent, 0, x, ROW.parent, 0, x, ROW.child, 0, x, ROW.child, 0, T0 - 0.06, ROW.child, 0];
}

function barGeometry(): BoxGeometry {
  const g = new BoxGeometry(1, BAR_H, 0.04);
  g.translate(0.5, 0, 0.02);
  return g;
}

function card(group: Group): void {
  const back = prop(new BoxGeometry(SIZE.w, SIZE.h, 0.03).translate(0, 0, -0.03), 0.13);
  group.add(back.mesh);
  group.add(strokes([...axis(), ...treeBracket()], { opacity: 0.75 }).lines);
}

export function capBeat(ctx: BeatContext): Beat {
  const group = new Group();
  group.position.set(...CHART_AT);
  group.rotation.order = "YXZ";
  group.rotation.y = CHART_FACING;
  group.rotation.x = -0.2;
  ctx.add(group);
  card(group);
  const parent = prop(barGeometry(), 0.72);
  parent.mesh.position.set(T0, ROW.parent, 0);
  parent.mesh.scale.x = BUDGET_SECONDS * SCALE;
  const child = prop(barGeometry(), 0.72);
  child.mesh.position.set(T0, ROW.child, 0);
  const asked = strokes([0, -BAR_H / 2, 0.05, 1, -BAR_H / 2, 0.05, 1, -BAR_H / 2, 0.05, 1, BAR_H / 2, 0.05, 1, BAR_H / 2, 0.05, 0, BAR_H / 2, 0.05], { opacity: 0.9, dash: 0.04 });
  asked.lines.position.set(T0, ROW.child, 0);
  const stop = strokes([at(BUDGET_SECONDS), ROW.axis - 0.1, 0.06, at(BUDGET_SECONDS), ROW.top, 0.06], { accent: true, opacity: 0.4 });
  const cursor = strokes([0, ROW.axis, 0.07, 0, ROW.top - 0.06, 0.07], { opacity: 0.85 });
  group.add(parent.mesh, child.mesh, asked.lines, stop.lines, cursor.lines);
  let since = 0;
  let lastPhase = clock.phase;
  return {
    update(dt) {
      since = clock.phase < lastPhase - 0.5 ? 0 : since + dt;
      lastPhase = clock.phase;
      const ask = ctx.reducedMotion ? ASKED_SECONDS : ASKED_SECONDS * smooth(since / GROW);
      const got = Math.min(ask, BUDGET_SECONDS);
      asked.lines.scale.x = Math.max(ask * SCALE, 0.001);
      child.mesh.scale.x = Math.max(got * SCALE, 0.001);
      const clamped = ask > BUDGET_SECONDS ? 1 : 0;
      stop.material.uniforms.uOpacity.value = 0.35 + 0.65 * clamped;
      cursor.lines.position.x = at(clock.phase * BUDGET_SECONDS);
      const trip = clock.phase > 0.97 ? 1 : 0;
      parent.glow(trip);
      child.glow(Math.max(trip, clamped * 0.6));
    },
    dispose() {},
  };
}
