
import { BufferAttribute, BufferGeometry, LineSegments } from "three";
import { ACCENT, lineMaterial } from "../../scene/materials";
import type { Beat, BeatContext } from "../../scene/types";
import { DECK_CORNER, DECK_NAME } from "./core";
import { smooth } from "./draw";
import { world } from "./layout";
import { resetWeather, weather, type TierId } from "./map";

export function directBeat(ctx: BeatContext): Beat {
  ctx.setFlowRate("batches", 2.2);
  ctx.setFlowRate("forecasts", 2.2);
  ctx.setFlowRate("persist", 2);
  return { update() {}, dispose() {} };
}

export function gridBeat(ctx: BeatContext): Beat {
  weather.clouds = 0.25;
  let t = 0;
  return {
    update(dt) {
      t += dt;
      weather.grid = ctx.reducedMotion ? 0 : t % 7 < 3.2 ? 0 : 1;
    },
    dispose() {
      resetWeather();
    },
  };
}

const APP_LINKS = ["score", "ranked"];
const FEEDS = ["cities", "batches", "forecasts"];
const CHAPTER_RATE = 2.5;
const LIFT = 1.5;
const CYCLE = { docked: 1.6, lift: 1.3, out: 4.6, back: 1.3 };
const PERIOD = CYCLE.docked + CYCLE.lift + CYCLE.out + CYCLE.back;

function liftAt(t: number): number {
  const s = t % PERIOD;
  if (s < CYCLE.docked) return 0;
  if (s < CYCLE.docked + CYCLE.lift) return smooth((s - CYCLE.docked) / CYCLE.lift);
  if (s < CYCLE.docked + CYCLE.lift + CYCLE.out) return 1;
  return 1 - smooth((s - CYCLE.docked - CYCLE.lift - CYCLE.out) / CYCLE.back);
}

function clearanceMark(ctx: BeatContext): (lift: number, opacity: number) => void {
  const [x0, y0, z] = world("core", [DECK_CORNER.x, DECK_CORNER.seat, DECK_CORNER.z]);
  const positions = new Float32Array(5 * 6);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  const material = lineMaterial({ color: ACCENT, opacity: 0 });
  const lines = new LineSegments(geometry, material);
  lines.frustumCulled = false;
  ctx.add(lines);
  const run = x0 - 0.32;
  const tick = 0.06;
  return (lift, opacity) => {
    const y1 = y0 + lift;
    positions.set([
      run, y0, z, run, y1, z,
      x0 - 0.05, y0, z, run - 0.09, y0, z,
      x0 - 0.05, y1, z, run - 0.09, y1, z,
      run - tick, y0 - tick, z, run + tick, y0 + tick, z,
      run - tick, y1 - tick, z, run + tick, y1 + tick, z,
    ]);
    geometry.attributes.position.needsUpdate = true;
    material.uniforms.uOpacity.value = opacity;
  };
}

export function standaloneBeat(ctx: BeatContext): Beat {
  const deck = ctx.piece("core").getObjectByName(DECK_NAME);
  if (!deck) throw new Error("where-sunny: the scoring piece has no deck to lift");
  const mark = clearanceMark(ctx);
  let t = 0;
  let unplugged = false;
  const setLinks = (docked: boolean): void => {
    for (const id of APP_LINKS) ctx.setFlowRate(id, docked ? CHAPTER_RATE : 0);
    for (const id of FEEDS) ctx.setFlowRate(id, docked ? 1 : 0);
  };
  return {
    update(dt) {
      t += dt;
      const e = ctx.reducedMotion ? 1 : liftAt(t);
      const hover = ctx.reducedMotion ? 0 : Math.sin(t * 1.7) * 0.04 * e;
      deck.position.y = LIFT * e + hover;
      mark(deck.position.y, 0.85 * smooth(e * 3 - 0.4));
      const out = e > 0.001;
      if (out !== unplugged) {
        unplugged = out;
        setLinks(!out);
      }
    },
    dispose() {
      deck.position.y = 0;
      setLinks(true);
    },
  };
}

export function reachBeat(ctx: BeatContext): Beat {
  weather.frozen = true;
  const steps: TierId[] = ["getaway", "day", "nearby", "day"];
  let t = 0;
  return {
    update(dt) {
      t += dt;
      weather.tier = ctx.reducedMotion ? "day" : steps[Math.floor(t / 2.8) % steps.length];
    },
    dispose() {
      resetWeather();
    },
  };
}
