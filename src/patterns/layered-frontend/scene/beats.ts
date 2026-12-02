import { BoxGeometry, CatmullRomCurve3, EdgesGeometry, LineSegments, Mesh, Vector3 } from "three";
import { ACCENT, lineMaterial, surfaceMaterial } from "../../../scene/materials";
import type { Beat, BeatContext } from "../../../scene/types";
import { chain, TRACE } from "./routes";

const TOKEN = { w: 0.38, h: 0.2, d: 0.38 };
const GLOW = 0.8;
const SPEED = 2.6;
const REST = 1.4;
const QUIET = 0.08;

export function traceBeat(ctx: BeatContext): Beat {
  for (const id of TRACE) ctx.setFlowRate(id, QUIET);
  const curve = new CatmullRomCurve3(chain(...TRACE).map((p) => new Vector3(...p)), false, "centripetal");
  const length = curve.getLength();
  const geometry = new BoxGeometry(TOKEN.w, TOKEN.h, TOKEN.d);
  const material = surfaceMaterial(0.9);
  material.emissive.setRGB(ACCENT.x * GLOW, ACCENT.y * GLOW, ACCENT.z * GLOW);
  const token = new Mesh(geometry, material);
  token.add(new LineSegments(new EdgesGeometry(geometry), lineMaterial({ color: ACCENT, opacity: 1 })));
  ctx.add(token);
  const travel = length / SPEED;
  const cycle = travel + REST;
  let t = 0;
  return {
    update(dt) {
      t = (t + dt) % cycle;
      token.visible = t < travel;
      curve.getPointAt(Math.min(t / travel, 1), token.position);
    },
    dispose() {},
  };
}
