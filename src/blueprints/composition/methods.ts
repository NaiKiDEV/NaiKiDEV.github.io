import type { CellTone } from "../kit/types";
import type { Pen } from "../kit/lines";
import { defines } from "./model";
import { METHODS, type Method, type Scene, type Variant } from "./scene";

export const CELL = 44;

export interface MethodCell {
  readonly key: string;
  readonly name: string;
  readonly text: string;
  readonly own: boolean;
  readonly built: boolean;
  readonly calls: number;
  readonly passed: number;
  readonly value: string;
  readonly tone?: CellTone;
  readonly x: number;
  readonly w: number;
}

type Texts = Readonly<Record<string, Readonly<Partial<Record<Method, string>>>>>;

const TEXTS: Readonly<Record<Variant, Texts>> = {
  inherit: {
    onlineMember: { total: "10% off, copied" },
    online: { add: "checks limit" },
    member: { total: "10% off" },
    order: { add: "stores a seat", addAll: "loops over add", total: "seats x 45.00" },
  },
  wrap: {
    member: { add: "forwards", addAll: "forwards", total: "10% off" },
    online: { add: "checks limit", addAll: "checks limit", total: "forwards" },
    order: { add: "stores a seat", addAll: "loops over add", total: "seats x 45.00" },
  },
  parts: {
    order: { add: "asks rules", addAll: "asks rules", total: "asks pricing" },
  },
};

const WIDE = 112;
const STEP = 120;

export function methodCells(scene: Scene, piece: string): MethodCell[] {
  const { variant } = scene;
  const built = scene.built.has(piece);
  if (variant === "inherit" && piece === "member") {
    return [
      { key: "add", name: "add, addAll", text: "inherited", own: false, built, calls: 0, passed: 0, value: "", x: 0, w: 121 },
      { key: "total", name: "total", text: TEXTS.inherit.member!.total!, own: true, built, calls: 0, passed: 0, value: "", x: 131, w: 121 },
    ];
  }
  return METHODS.map((method, i) => {
    const own = defines(variant, piece, method);
    const ran = scene.ran.get(`${piece}.${method}`);
    const text = !own ? "inherited" : piece === "order" && method === "addAll" && scene.oneStep && variant !== "parts" ? "stores all" : TEXTS[variant][piece]![method]!;
    const calls = ran?.calls ?? 0;
    return { key: method, name: method, text, own, built, calls, passed: ran?.passed ?? 0, value: ran?.value || (calls > 1 ? `${calls} calls` : ""), tone: ran?.tone, x: i * STEP, w: WIDE };
  });
}

const toneOf = (cell: MethodCell): CellTone => cell.tone ?? (cell.key === "total" ? "read" : "write");

function border(cell: MethodCell): string {
  if (!cell.own) return `fill:none;stroke:var(--line-strong);stroke-dasharray:3 3;opacity:${cell.built ? 1 : 0.6}`;
  if (cell.calls > 0) return `fill:color-mix(in srgb, var(--bp-${toneOf(cell)}) 9%, transparent);stroke:var(--bp-${toneOf(cell)});stroke-dasharray:none;opacity:1`;
  return `fill:none;stroke:${cell.built ? "var(--muted)" : "var(--line-strong)"};stroke-dasharray:none;opacity:1`;
}

export function drawMethods(pen: Pen, cells: readonly MethodCell[], before: readonly MethodCell[] | undefined): void {
  for (const cell of cells) {
    const { key, x, w } = cell;
    const was = before?.find((c) => c.key === key);
    pen.put("rect", `box-${key}`, { x: x + 0.5, y: 0.5, width: w - 1, height: CELL - 1, style: border(cell) });
    if (was && was.calls !== cell.calls) pen.wash(`wash-${key}`, x + 1, 1, w - 2, CELL - 2, toneOf(cell));
    else pen.put("rect", `wash-${key}`, { class: "bp-wash", x: x + 1, y: 1, width: w - 2, height: CELL - 2 });
    const idle: CellTone | undefined = cell.built ? undefined : "muted";
    pen.text(`name-${key}`, x + 6, 18, cell.name, { tone: cell.own && cell.built ? "strong" : "muted" });
    pen.text(`text-${key}`, x + 6, 34, cell.text, { tone: cell.own ? idle : "muted" });
    pen.text(`value-${key}`, x + w - 6, 18, cell.value, { end: true, tone: cell.calls ? toneOf(cell) : undefined });
    if (cell.passed > 0) {
      const at = x + w - 18;
      const fresh = !pen.has(`pass-${key}`);
      const path = pen.line(`pass-${key}`, `M${at} 0V${CELL}M${at - 4} ${CELL - 6}L${at} ${CELL}L${at + 4} ${CELL - 6}`, `stroke:var(--bp-${toneOf(cell)});stroke-width:1.4`);
      if (fresh && pen.moving) {
        path.style.transformBox = "fill-box";
        path.style.transformOrigin = "50% 0";
        path.animate([{ transform: "scaleY(0)" }, { transform: "scaleY(1)" }], { duration: 260, easing: "cubic-bezier(0.16, 1, 0.3, 1)" });
      }
    }
  }
}
