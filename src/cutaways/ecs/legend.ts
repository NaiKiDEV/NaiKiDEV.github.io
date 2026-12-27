import type { Pen, Rect } from "./pen.ts";

export type Key = "read" | "write" | "need" | "none" | "lookup" | "fire" | "selected" | "changed" | "unchanged" | "spawn" | "despawn" | "add" | "remove" | "clash" | "idle" | "row" | "capacity" | "live" | "free" | "generation" | "unmet" | "record" | "waits";

const LABELS: Record<Key, string> = {
  read: "read",
  write: "written",
  need: "required",
  none: "excluded",
  unmet: "not met",
  lookup: "looked up",
  fire: "fire",
  selected: "selected",
  changed: "changed",
  unchanged: "unchanged",
  spawn: "spawn",
  despawn: "despawn",
  add: "add",
  remove: "remove",
  clash: "conflict",
  waits: "waits because of a conflict",
  idle: "idle",
  row: "one row",
  capacity: "unused capacity",
  live: "live",
  free: "free",
  generation: "larger: higher generation",
  record: "records commands",
};

export function drawLegend(pen: Pen, keys: readonly Key[], r: Rect): void {
  const mid = r.y + r.h / 2;
  const gap = r.w < 480 ? 11 : 20;
  let x = r.x;
  for (const key of keys) {
    const label = LABELS[key];
    const w = 13 + pen.measure(label);
    if (x + w > r.x + r.w + 1) return;
    const cx = x + 4;
    if (key === "read" || key === "write" || key === "need" || key === "none") pen.mark(key, cx, mid);
    else if (key === "spawn" || key === "despawn" || key === "add" || key === "remove") pen.command(key, cx, mid);
    else if (key === "record") pen.command("spawn", cx, mid, "muted");
    else if (key === "unmet") pen.ring(cx, mid, 4.5, "text", 0.9, 1.1, [2, 2]);
    else if (key === "lookup") pen.line(x - 1, mid + 4, x + 8, mid - 4, "lookup", 1, 2);
    else if (key === "fire") pen.dot(cx, mid, 3, "fire");
    else if (key === "selected") pen.box(cx - 4.5, mid - 4.5, 9, 9, "pick", 1, 1.6);
    else if (key === "changed") pen.dot(cx, mid, 4, "changed");
    else if (key === "unchanged") pen.ring(cx, mid, 3.4, "text", 0.8, 1.1);
    else if (key === "clash" || key === "waits") pen.line(x - 1, mid, x + 9, mid, "clash", 1, 2);
    else if (key === "idle") pen.line(x - 2, mid, x + 9, mid, "muted", 1, 1.4, [1, 4]);
    else if (key === "row") pen.fill(cx - 1.5, mid - 1.5, 3, 3, "text");
    else if (key === "capacity") pen.box(cx - 5, mid - 4.5, 10, 9, "muted", 1, 1, [2, 3]);
    else if (key === "live") pen.dot(cx, mid, 3, "text");
    else if (key === "free") pen.ring(cx, mid, 3, "muted");
    else pen.dot(cx, mid, 4.5, "text");
    pen.text(label, x + 13, mid + 4, "muted");
    x += w + gap;
  }
}
