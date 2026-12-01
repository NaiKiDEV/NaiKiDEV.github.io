import { BoxGeometry, type CatmullRomCurve3 } from "three";
import type { Beat, BeatContext, Vec3 } from "../../scene/types";
import { circleXZ, smooth } from "./draw";
import { UNIT_TOP, world } from "./layout";
import { FLOW_PATHS } from "./paths";
import { curveOf, phaseIn, prop, strokes, type Prop } from "./props";

const CHIP = { w: 0.66, h: 0.08 };
const TRAVEL = 2.3;
const PERIOD = 11;
const FADE_AT = 9.6;
const HOVER = UNIT_TOP + 0.85;

type Glyph = "deadline" | "canceled";

interface Chip {
  prop: Prop;
  curve: CatmullRomCurve3;
  start: number;
}

const above = (piece: "timeout" | "step" | "cancel", dx = 0): Vec3 => world(piece, [dx, HOVER, 0]);
const apisTop = (x: number): Vec3 => world("apis", [x, 1.45, -0.1]);

function glyph(kind: Glyph): number[] {
  const y = CHIP.h / 2 + 0.003;
  if (kind === "deadline") return [...circleXZ(0, y, 0, 0.23, 32), 0, y, 0, 0, y, -0.18, 0, y, 0, 0.13, y, 0.06];
  const r = 0.19;
  return [-r, y, -r, r, y, r, -r, y, r, r, y, -r];
}

function chip(ctx: BeatContext, kind: Glyph, path: readonly Vec3[], start: number): Chip {
  const made = prop(new BoxGeometry(CHIP.w, CHIP.h, CHIP.w), 0.22);
  made.mesh.add(strokes(glyph(kind), { opacity: 1 }).lines);
  made.fade(0);
  ctx.add(made.mesh);
  return { prop: made, curve: curveOf(path), start };
}

function move(c: Chip, t: number, time: number): void {
  const u = smooth(phaseIn(t, c.start, TRAVEL));
  c.curve.getPointAt(u, c.prop.mesh.position);
  const resting = u >= 1 ? 1 : 0;
  c.prop.mesh.position.y += resting * Math.sin(time * 2 + c.start) * 0.03;
  c.prop.mesh.rotation.y = 0.6 + u * Math.PI;
  c.prop.fade(phaseIn(t, c.start - 0.3, 0.3) * (1 - phaseIn(t, FADE_AT, 0.6)));
  c.prop.glow(resting);
}

export function reasonsBeat(ctx: BeatContext): Beat {
  for (const id of ["deadline", "fetch", "manual"]) ctx.setFlowRate(id, 0.3);
  const fetchTop = apisTop(-0.2);
  const listenerTop = apisTop(1.75);
  const chips = [
    chip(ctx, "deadline", [above("timeout"), ...FLOW_PATHS.deadline, above("step")], 0.4),
    chip(ctx, "deadline", [above("step"), ...FLOW_PATHS.fetch, fetchTop], 3.0),
    chip(ctx, "canceled", [above("cancel"), ...FLOW_PATHS.manual, listenerTop], 5.8),
  ];
  let t = 0;
  let time = 0;
  return {
    update(dt) {
      time += dt;
      t = ctx.reducedMotion ? FADE_AT - 0.5 : (t + dt) % PERIOD;
      for (const c of chips) move(c, t, time);
    },
    dispose() {},
  };
}
