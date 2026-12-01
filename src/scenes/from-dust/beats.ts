import { BoxGeometry, EdgesGeometry, Group, LineSegments, Mesh } from "three";
import { ACCENT, lineMaterial, surfaceMaterial } from "../../scene/materials";
import type { Beat, BeatContext } from "../../scene/types";
import { clamp01, smooth } from "./draw";
import { SERIES_AT, world } from "./layout";
import { economy, ledger, orrery, resetFromDust } from "./state";

const TICK_RATE = 1;

function phase(t: number, start: number, length: number): number {
  return smooth((t - start) / length);
}

export function splitBeat(ctx: BeatContext): Beat {
  ctx.setFlowRate("tick", 0.12);
  for (const id of ["actions", "signals", "broadcast", "read"]) ctx.setFlowRate(id, 1.8);
  return { update() {}, dispose() {} };
}

const FREEZE = { busy: 3.6, drain: 0.5, frozen: 1.5, rebuild: 1.2, period: 9 };
const PAUSE_BAR = { w: 0.15, h: 0.55, d: 0.1, gap: 0.27 };

function pauseGlyph(ctx: BeatContext, at: readonly [number, number, number]): Group {
  const glyph = new Group();
  for (const side of [-1, 1]) {
    const bar = block(ctx, 0.92, true);
    glyph.add(bar);
    bar.scale.set(PAUSE_BAR.w, PAUSE_BAR.h, PAUSE_BAR.d);
    bar.position.set((side * PAUSE_BAR.gap) / 2, 0, 0);
  }
  glyph.position.set(at[0], at[1], at[2]);
  glyph.rotation.y = 0.35;
  glyph.visible = false;
  ctx.add(glyph);
  return glyph;
}

export function freezeBeat(ctx: BeatContext): Beat {
  ctx.setFlowRate("tick", TICK_RATE);
  const canvasPaused = pauseGlyph(ctx, world("scene", [0, 1.15, 0]));
  const storeFrozen = pauseGlyph(ctx, world("store", [0, 2.35, 0]));
  let t = 0;
  return {
    update(dt) {
      t = ctx.reducedMotion ? FREEZE.busy * 0.5 : (t + dt) % FREEZE.period;
      const collapseAt = FREEZE.busy;
      const releaseAt = collapseAt + FREEZE.frozen;
      orrery.paused = t < collapseAt;
      const down = phase(t, collapseAt, FREEZE.drain);
      const up = phase(t, releaseAt, FREEZE.rebuild);
      ledger.drain = down * (1 - up);
      orrery.implode = phase(t, collapseAt, 0.8) * (1 - up);
      canvasPaused.visible = t < collapseAt - 0.2;
      storeFrozen.visible = t >= collapseAt && t < releaseAt;
    },
    dispose() {
      resetFromDust();
    },
  };
}

const LOAD = { live: 3.2, load: 2.8, period: 8 };

export function catchupBeat(ctx: BeatContext): Beat {
  let t = 0;
  let loading: boolean | null = null;
  return {
    update(dt) {
      t = ctx.reducedMotion ? LOAD.live + 1 : (t + dt) % LOAD.period;
      const now = t >= LOAD.live && t < LOAD.live + LOAD.load;
      ledger.surge = clamp01(Math.sin(Math.PI * clamp01((t - LOAD.live) / (LOAD.load + 1))));
      if (now === loading) return;
      loading = now;
      economy.sweep = now;
      ctx.setFlowRate("tick", now ? 0 : TICK_RATE);
      ctx.setFlowRate("advance", now ? 4 : 1.6);
      ctx.setFlowRate("rehydrate", now ? 14 : 0);
    },
    dispose() {
      resetFromDust();
    },
  };
}

const SERIES = { units: 6, first: 0.13, growth: 1.4, pitch: 0.22, w: 0.16, period: 8 };
const TRAY_TOP = 0.04;
const SERIES_TIMES = { appear: 0.4, slide: 2.6, slideLength: 1.1, merge: 3.9, mergeLength: 0.5, out: 7.2 };

function seriesHeights(): number[] {
  return Array.from({ length: SERIES.units }, (_, k) => SERIES.first * Math.pow(SERIES.growth, k));
}

function block(ctx: BeatContext, tone: number, accent: boolean): Mesh {
  const geometry = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const mesh = new Mesh(geometry, surfaceMaterial(tone));
  mesh.castShadow = true;
  mesh.add(new LineSegments(new EdgesGeometry(geometry), lineMaterial(accent ? { color: ACCENT, opacity: 1 } : { opacity: 0.9 })));
  ctx.add(mesh);
  return mesh;
}

export function seriesBeat(ctx: BeatContext): Beat {
  const [ox, oy, oz] = SERIES_AT;
  const heights = seriesHeights();
  const total = heights.reduce((a, b) => a + b, 0);
  const columnX = ox + SERIES.pitch * (SERIES.units - 1);
  const tray = block(ctx, 0.3, false);
  tray.scale.set(SERIES.pitch * SERIES.units + 0.2, 0.04, 0.5);
  tray.position.set(ox + (SERIES.pitch * (SERIES.units - 1)) / 2, oy, oz);
  const units = heights.map(() => block(ctx, 0.8, false));
  const column = block(ctx, 0.86, true);
  const dims = ctx.dimensions();
  let t = 0;
  return {
    update(dt) {
      t = ctx.reducedMotion ? SERIES_TIMES.merge + 1 : (t + dt) % SERIES.period;
      const slide = phase(t, SERIES_TIMES.slide, SERIES_TIMES.slideLength);
      const merged = phase(t, SERIES_TIMES.merge, SERIES_TIMES.mergeLength);
      const out = 1 - phase(t, SERIES_TIMES.out, 0.6);
      let stack = 0;
      units.forEach((mesh, k) => {
        const grow = phase(t, k * SERIES_TIMES.appear, 0.3) * (1 - merged);
        const x = ox + SERIES.pitch * k;
        mesh.position.set(x + (columnX - x) * slide, oy + TRAY_TOP + stack * slide, oz);
        mesh.scale.set(SERIES.w, Math.max(heights[k] * grow, 0.001), SERIES.w);
        mesh.visible = grow > 0.01;
        stack += heights[k];
      });
      const h = total * merged * out;
      column.position.set(columnX, oy + TRAY_TOP, oz);
      column.scale.set(SERIES.w * 1.25, Math.max(h, 0.001), SERIES.w * 1.25);
      column.visible = h > 0.01;
      dims.set([columnX, oy + TRAY_TOP + total / 2, oz + SERIES.w * 0.65], SERIES.w * 1.25, total, merged * out * 0.9);
    },
    dispose() {
      dims.dispose();
    },
  };
}
