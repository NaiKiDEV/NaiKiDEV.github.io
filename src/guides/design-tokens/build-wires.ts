import { boxIn, textIn, type Box } from "../kit/leaders.ts";
import type { Point } from "../kit/wires.ts";
import type { Chain } from "./build.ts";

export type Wires = ReadonlyMap<string, readonly Point[]>;

interface Spot {
  readonly box: Box;
  readonly left: number;
  readonly right: number;
  readonly y: number;
}

const GAP = 6;

function spot(host: DOMRect, line: Element | null): Spot | null {
  const text = textIn(host, line?.querySelector("[data-ink]") ?? null);
  const box = boxIn(host, line?.closest("pre") ?? null);
  if (!text || !box) return null;
  return { box, left: text.left - GAP, right: Math.min(text.right + GAP, box.right), y: text.midY };
}

const step = (from: Point, lane: number, to: Point): Point[] => [from, { x: lane, y: from.y }, { x: lane, y: to.y }, to];

function trunk(files: readonly Box[], css: Box): [string, Point[]][] {
  const floor = Math.max(...files.map((f) => f.bottom)) + 14;
  const target = css.left + css.width * 0.62;
  return files.map((box, i) => {
    const under = files.some((other) => other !== box && other.left === box.left && other.top > box.top);
    const from = under ? { x: box.right, y: box.bottom - 16 } : { x: box.midX, y: box.bottom };
    const lane = under ? box.right + 9 : box.midX;
    return [`trunk-${i}`, [from, { x: lane, y: from.y }, { x: lane, y: floor }, { x: target, y: floor }, { x: target, y: css.top }]];
  });
}

export function buildWires(map: HTMLElement, chain: Chain): Wires {
  const out = new Map<string, readonly Point[]>();
  const host = map.getBoundingClientRect();
  const file = (name: string) => map.querySelector(`[data-file="${name}"]`);
  const files = chain.files.map((link) => spot(host, file(link.file)?.querySelector(`[data-token="${link.token}"]`) ?? null));
  const variant = map.querySelector("[data-output].is-shown");
  const css = chain.css.map((link) => spot(host, variant?.querySelector(`[data-block="${link.mode}"] [data-name="${link.name}"]`) ?? null));
  const button = boxIn(host, map.querySelector(".ds-button"));
  const boxes = [...map.querySelectorAll("[data-file] pre")].map((el) => boxIn(host, el)).filter((b) => b !== null);
  const last = css[css.length - 1];
  const [first, role, part] = files;
  if (!first || !role || !part || !last || !button) return out;

  css.slice(0, -1).forEach((from, i) => {
    const to = css[i + 1];
    if (from && to && from.left > from.box.left + 14) out.set(`css-${i}`, step({ x: from.left, y: from.y - 3 + 3 * i }, from.box.left + 6 + i * 5, { x: to.left, y: to.y - (i === 0 && css.length > 2 ? 3 : 0) }));
  });

  const across = role.box.left > first.box.right && part.box.left > role.box.right && button.left > last.box.right;
  if (across) {
    out.set("file-0", step({ x: first.right, y: first.y }, (first.box.right + role.box.left) / 2, { x: role.left, y: role.y }));
    out.set("file-1", step({ x: role.right, y: role.y }, (role.box.right + part.box.left) / 2 + 5, { x: part.left, y: part.y }));
    out.set("button", step({ x: last.right, y: last.y }, (last.box.right + button.left) / 2 - 8, { x: button.left - 2, y: button.midY }));
    for (const [id, points] of trunk(boxes, last.box)) out.set(id, points);
  } else if (first.box.left === role.box.left && role.box.left === part.box.left && host.width - first.box.right > 12) {
    const lane = host.width - 6;
    out.set("button", step({ x: first.right, y: first.y }, lane, { x: button.right + 2, y: button.midY }));
    out.set("file-0", [{ x: role.right, y: role.y }, { x: lane, y: role.y }]);
    out.set("file-1", [{ x: part.right, y: part.y }, { x: lane, y: part.y }]);
    out.set("css", [{ x: last.right, y: last.y }, { x: lane, y: last.y }]);
  }
  return out;
}

export function mix(from: readonly Point[] | undefined, to: readonly Point[], t: number): readonly Point[] {
  if (!from || from.length !== to.length) return to;
  return to.map((p, i) => ({ x: from[i].x + (p.x - from[i].x) * t, y: from[i].y + (p.y - from[i].y) * t }));
}
