import { axisOf } from "./clock.ts";
import type { Box } from "./layout.ts";
import type { Pen } from "./pen.ts";
import { rgba } from "./palette.ts";
import { dim, lookAt, type Shot } from "./shot.ts";
import type { Layer } from "./scene.ts";
import { seconds } from "./words.ts";

function scaleOf(shot: Shot): { max: number; step: number; k: number } {
  const { time } = shot.layout;
  const a = axisOf(Math.max(shot.scene.plan.wall, shot.scene.previous), time.w);
  return { ...a, k: time.w / a.max };
}

export function barOf(shot: Shot, layer: Layer): Box | null {
  const step = shot.scene.plan.steps[layer.step];
  if (!step || layer.fate !== "made" || step.seconds <= 0) return null;
  const { time } = shot.layout;
  const { k } = scaleOf(shot);
  const pad = shot.layout.single ? 1 : 1.5;
  return { x: time.x + step.start * k, y: time.y + (time.lanes.get(layer.stage) ?? 0) * time.lane + pad, w: Math.max(1, step.seconds * k), h: time.lane - pad * 2 };
}

export function drawTime(pen: Pen, shot: Shot): void {
  const { ctx, colors } = pen;
  const { time, single, narrow } = shot.layout;
  const { scene } = shot;
  const { max, step, k } = scaleOf(shot);
  const failed = scene.plan.error !== "";
  const now = shot.built ? Math.max(0, Math.min(scene.plan.wall, (shot.t - shot.clock.start) / shot.clock.rate)) : 0;
  const running = shot.built && shot.t > shot.clock.start && shot.t < shot.clock.stop;
  const bottom = time.axis;

  if (!single) {
    scene.columns.forEach((c) => {
      const i = time.lanes.get(c.stage);
      if (i === undefined) return;
      const y = time.y + i * time.lane + time.lane / 2;
      pen.sans(11);
      const ran = c.layers.some((l) => l.fate === "made");
      pen.write(c.name, 0, y + 4, c.needed ? (ran ? colors.text : colors.muted) : rgba(colors.muted, 0.7), time.x - 6);
      pen.line(time.x, Math.round(y) + 0.5, time.x + time.w, Math.round(y) + 0.5, rgba(colors.line, 0.9));
    });
  }

  for (const layer of scene.layers.values()) {
    const b = barOf(shot, layer);
    if (!b) continue;
    const look = lookAt(shot, layer.step);
    const s = scene.plan.steps[layer.step];
    if (!s) continue;
    ctx.globalAlpha = dim(shot, layer.step);
    ctx.fillStyle = colors.bg;
    ctx.fillRect(b.x, b.y, b.w, b.h);
    const done = shot.built ? Math.max(0, Math.min(1, (now - s.start) / s.seconds)) : 0;
    if (done > 0) {
      ctx.fillStyle = rgba(colors.made, layer.step === shot.pointed ? 0.55 : 0.32);
      ctx.fillRect(b.x, b.y, b.w * done, b.h);
    }
    if (b.w > 3) pen.frame(b, look.seen || shot.built ? rgba(colors.made, done > 0 ? 0.9 : 0.5) : rgba(colors.muted, 0.5), done > 0 ? null : [3, 3]);
    else {
      ctx.fillStyle = rgba(colors.made, done > 0 ? 1 : 0.5);
      ctx.fillRect(b.x, b.y, Math.max(1.2, b.w), b.h);
    }
    if (single || b.w > 60) {
      pen.mono(11);
      const label = `${layer.short} ${seconds(layer.seconds)}`;
      const w = ctx.measureText(label).width;
      const cy = b.y + b.h / 2 + 3.8;
      if (w < b.w - 8 && b.h >= 11) pen.write(label, b.x + 5, cy, colors.text);
      else if (single && b.w > 30) pen.write(pen.fit(layer.short, b.w - 8), b.x + 5, cy, colors.text);
    }
  }
  ctx.globalAlpha = 1;

  if (!failed && scene.plan.wall === 0 && scene.plan.steps.length > 0) {
    pen.sans(11);
    pen.write("No step runs", time.x + (single ? 4 : 6), time.y + (single ? time.lane / 2 + 4 : time.lane * time.lanes.size - 4), colors.muted);
  }

  pen.line(time.x, bottom + 0.5, time.x + time.w, bottom + 0.5, colors.lineStrong);
  pen.mono(11);
  const wall = scene.plan.wall;
  const marks: { x: number; w: number }[] = [];
  const mark = (at: number, text: string, color: string, align = 0.5, pushed = false): void => {
    const w = ctx.measureText(text).width;
    let x = Math.max(time.x, Math.min(time.x + time.w - w, time.x + at * k - w * align));
    const block = marks.find((m) => x < m.x + m.w + 5 && x + w + 5 > m.x);
    if (block) {
      if (!pushed || block.x - w - 5 < time.x) return;
      x = block.x - w - 5;
    }
    marks.push({ x, w });
    pen.write(text, x, bottom + 13.5, color);
  };
  if (scene.previous > 0 && !failed) {
    const x = Math.round(time.x + scene.previous * k) + 0.5;
    pen.line(x, time.y - 3, x, bottom + 3, rgba(colors.muted, 0.9), [2, 2]);
    const text = seconds(scene.previous);
    const close = Math.abs(scene.previous - wall) * k < 70;
    if (Math.abs(scene.previous - wall) * k > 4) mark(scene.previous, close ? `was ${text}` : narrow ? `last ${text}` : `last build ${text}`, colors.muted, close && scene.previous > wall ? 0.1 : 0.5);
  }
  if (!failed && wall > 0) {
    const x = Math.round(time.x + (running ? now : wall) * k) + 0.5;
    const reached = shot.built && shot.t >= shot.clock.start;
    pen.line(x, time.y - 3, x, bottom + 3, reached ? colors.text : rgba(colors.text, 0.45), null, running ? 1.4 : 1);
    mark(running ? now : wall, seconds(running ? Math.max(0.1, now) : wall), reached ? colors.text : colors.muted, 0.5, true);
  }
  for (let s = 0; s <= max; s += step) {
    const x = Math.round(time.x + s * k) + 0.5;
    pen.line(x, bottom, x, bottom + 3, colors.lineStrong);
    mark(s, s === 0 ? "0 s" : String(s), rgba(colors.muted, 0.85));
  }
}
