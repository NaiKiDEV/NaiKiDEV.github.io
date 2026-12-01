import type { CatmullRomCurve3 } from "three";
import type { Beat, BeatContext, Vec3 } from "../../scene/types";
import { keyGeometry, smooth } from "./draw";
import { UNIT_TOP, between, world } from "./layout";
import { FLOW_PATHS } from "./paths";
import { curveOf, phaseIn, prop, type Prop } from "./props";
import { ROOT_SLOT } from "./root";
import { signals } from "./state";
import { KEY_TEETH } from "./value";

const OTHER_TEETH = [0.025, 0.06, 0.02, 0.055];
const KEY_SCALE = 2.2;
const PERIOD = 9.5;
const MATCH = { start: 0.2, travel: 1.9, hover: 1.0 };
const MISS = { start: 3.8, travel: 1.9, hover: 0.7, home: 1.5, rest: 0.9 };

const lookupEnd = FLOW_PATHS.lookup[FLOW_PATHS.lookup.length - 1];
const slot = world("bg", [ROOT_SLOT.x, UNIT_TOP + 0.06, ROOT_SLOT.z]);
const missPath: Vec3[] = [lookupEnd, between(lookupEnd, slot, 0.45, 1.3), [slot[0], slot[1] + 0.5, slot[2]], slot];

function makeKey(ctx: BeatContext, teeth: readonly number[]): Prop {
  const key = prop(keyGeometry(teeth).translate(-0.2, 0, -0.03), 0.9);
  key.mesh.scale.setScalar(KEY_SCALE);
  key.fade(0);
  ctx.add(key.mesh);
  return key;
}

function ride(key: Prop, curve: CatmullRomCurve3, u: number, spin: number): void {
  curve.getPointAt(Math.min(Math.max(u, 0), 1), key.mesh.position);
  key.mesh.rotation.y = spin;
}

function matchKey(key: Prop, curve: CatmullRomCurve3, t: number): boolean {
  const u = smooth(phaseIn(t, MATCH.start, MATCH.travel));
  const end = MATCH.start + MATCH.travel;
  const fadeOut = phaseIn(t, end + MATCH.hover, 0.4);
  ride(key, curve, u, t * 1.4);
  key.mesh.position.y += 0.1 * smooth(phaseIn(t, end, 0.3));
  key.fade(phaseIn(t, MATCH.start, 0.25) * (1 - fadeOut));
  key.glow(t > end ? 1 : 0);
  return t > end;
}

function missKey(key: Prop, lookup: CatmullRomCurve3, home: CatmullRomCurve3, t: number): boolean {
  const atValue = MISS.start + MISS.travel;
  const leave = atValue + MISS.hover;
  const settled = leave + MISS.home;
  if (t < atValue) ride(key, lookup, smooth(phaseIn(t, MISS.start, MISS.travel)), t * 1.4);
  else if (t < leave) {
    ride(key, lookup, 1, atValue * 1.4 + Math.sin((t - atValue) * 18) * 0.25);
  } else ride(key, home, smooth(phaseIn(t, leave, MISS.home)), atValue * 1.4);
  key.fade(phaseIn(t, MISS.start, 0.25) * (1 - phaseIn(t, settled + MISS.rest, 0.5)));
  key.glow(0);
  return t > settled;
}

export function keysBeat(ctx: BeatContext): Beat {
  ctx.setFlowRate("lookup", 0);
  const lookup = curveOf(FLOW_PATHS.lookup);
  const home = curveOf(missPath);
  const match = makeKey(ctx, KEY_TEETH);
  const other = makeKey(ctx, OTHER_TEETH);
  let t = 0;
  let hit = false;
  return {
    update(dt) {
      t = (t + dt) % PERIOD;
      if (ctx.reducedMotion) t = MATCH.start + MATCH.travel + 0.5;
      const arrived = matchKey(match, lookup, t);
      if (arrived && !hit) signals.valueHits++;
      hit = arrived;
      missKey(other, lookup, home, ctx.reducedMotion ? 0 : t);
    },
    dispose() {},
  };
}
