import type { CellTone, DrawPart } from "../kit/types";
import { Pen } from "../kit/lines";
import { LIMIT, MEMBER_PERCENT } from "./model";
import type { Scene } from "./scene";

const PLACES = 8;
const PLACE = { w: 34, h: 26, gap: 8 };
const BAR = 38;
const LABEL = 60;
const HAIR = "stroke:var(--line-strong)";

const placeX = (i: number): number => i * (PLACE.w + PLACE.gap) + (i >= LIMIT ? 8 : 0);

export function ruleSheet(scene: Scene): DrawPart {
  const { check } = scene;
  const built = scene.built.has("online");
  const state = { check, built };
  return {
    kind: "draw",
    id: "allows",
    h: 81,
    state,
    draw(host, w, _h, was) {
      const before = was as typeof state | undefined;
      const changed = Boolean(before) && JSON.stringify(before?.check) !== JSON.stringify(check);
      const pen = new Pen(host, Boolean(before));
      const idle: CellTone | undefined = built ? undefined : "muted";
      const answer: CellTone = check?.ok ? "ok" : "fail";
      pen.text("call", 0, 12, check ? `allows(${check.held}, ${check.adding})` : "allows(held, adding)", { tone: check ? "strong" : idle });
      pen.text("answer", w, 12, check ? (check.ok ? "yes" : "no") : "", { end: true, tone: answer });
      for (let i = 0; i < PLACES; i++) {
        const held = check !== null && i < check.held;
        const adding = check !== null && !held && i < check.held + check.adding;
        const over = adding && i >= LIMIT;
        const x = placeX(i);
        const color = over ? "var(--bp-fail)" : adding ? "var(--bp-read)" : held ? "var(--muted)" : "var(--line-strong)";
        const fill = held ? "color-mix(in srgb, var(--muted) 30%, transparent)" : adding ? `color-mix(in srgb, ${color} 22%, transparent)` : "none";
        const box = pen.put("rect", `place-${i}`, { x: x + 0.5, y: 22.5, width: PLACE.w - 1, height: PLACE.h - 1, style: `fill:${fill};stroke:${color};opacity:${i >= LIMIT && !over ? 0.5 : 1}` });
        if (changed && adding) pen.enter(box, 0, -8);
      }
      const edge = placeX(LIMIT) - 8;
      pen.line("limit", `M${edge} 18V53`, `stroke:${check && !check.ok ? "var(--bp-fail)" : "var(--muted)"};stroke-width:1.4`);
      pen.text("max", edge, 64, `limit ${LIMIT}`, { middle: true, tone: idle });
      const after = check ? check.held + check.adding : 0;
      pen.text("sum", 0, 78, check ? `${check.held} held and ${check.adding} more make ${after}` : "", { tone: check ? answer : undefined });
      pen.sweep();
    },
  };
}

export function priceSheet(scene: Scene, piece: "standard" | "member"): DrawPart {
  const priced = scene.priced?.piece === piece ? scene.priced : null;
  const built = scene.built.has(piece);
  const percent = piece === "member" ? MEMBER_PERCENT : 0;
  const state = { priced, built };
  return {
    kind: "draw",
    id: "price",
    h: 121,
    state,
    draw(host, w, _h, was) {
      const before = was as typeof state | undefined;
      const changed = Boolean(before) && JSON.stringify(before?.priced) !== JSON.stringify(priced);
      const pen = new Pen(host, Boolean(before));
      const idle: CellTone | undefined = built ? undefined : "muted";
      const kept = w * (1 - percent / 100);
      pen.text("call", 0, 12, "total", { tone: priced ? "strong" : idle });
      pen.text("sub", w, 12, priced?.sub ?? "subtotal", { end: true, tone: priced ? undefined : "muted" });
      pen.put("rect", "whole", { x: 0.5, y: 28.5, width: w - 1, height: BAR, style: `fill:none;stroke-dasharray:${percent ? "3 3" : "none"};${HAIR}` });
      const bar = pen.put("rect", "kept", {
        x: 0.5,
        y: 28.5,
        width: kept - 1,
        height: BAR,
        style: priced ? "fill:color-mix(in srgb, var(--bp-ok) 22%, transparent);stroke:var(--bp-ok)" : `fill:none;stroke:${built ? "var(--muted)" : "var(--line-strong)"}`,
      });
      if (changed && priced) pen.grow(bar, "left");
      pen.text("percent", w, 88, percent ? `${percent}% off` : "no change", { end: true, tone: idle });
      pen.text("total", 0, 116, priced ? "result" : "", {});
      pen.text("result", w, 116, priced?.total ?? "", { end: true, tone: "ok" });
      pen.sweep();
    },
  };
}

export interface Slots {
  readonly y: number;
  readonly h: number;
  readonly rule: string | null;
  readonly pricing: string | null;
}

export function drawPlugs(pen: Pen, at: Slots, before: Slots | undefined): void {
  const sides = [
    { key: "rules", x: 0, w: 170, name: at.rule, old: before?.rule },
    { key: "pricing", x: 182, w: 170, name: at.pricing, old: before?.pricing },
  ];
  for (const side of sides) {
    const { key, x, w, name } = side;
    const inner = x + LABEL;
    pen.line(`slot-${key}`, `M${x + 0.5} ${at.y + at.h}V${at.y + 0.5}H${x + w - 0.5}V${at.y + at.h}`, HAIR);
    pen.text(`label-${key}`, x + 7, at.y + at.h / 2 + 4, key, { tone: name ? undefined : "muted" });
    const swapped = pen.moving && side.old !== name;
    if (swapped && side.old) {
      const leaving = pen.host.appendChild(pen.host.querySelector(`[data-plug="${key}"]`)!.cloneNode(true) as SVGGElement);
      leaving.removeAttribute("data-plug");
      leaving.animate([{ opacity: 1, transform: "translateY(0px)" }, { opacity: 0, transform: `translateY(${at.h}px)` }], { duration: 300, easing: "cubic-bezier(0.7, 0, 0.84, 0)", fill: "forwards" }).onfinish = () => leaving.remove();
    }
    if (!name) continue;
    const plug = pen.group(`plug-${key}`, { "data-plug": key });
    plug.put("rect", "box", { x: inner + 0.5, y: at.y + 6.5, width: w - LABEL - 7, height: at.h - 6, style: "fill:color-mix(in srgb, var(--bp-write) 12%, transparent);stroke:var(--bp-write)" });
    plug.text("name", inner + (w - LABEL - 7) / 2, at.y + at.h / 2 + 7, name, { middle: true, tone: "strong" });
    plug.sweep();
    if (swapped) pen.enter(plug.host, 0, at.h);
  }
}
