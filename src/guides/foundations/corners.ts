import { BOX_OFFICE } from "../kit/tokens.ts";

export interface CornerState {
  readonly outer: number;
  readonly pad: number;
  readonly rule: string;
}

export interface Corner {
  readonly outer: number;
  readonly pad: number;
  readonly inner: number;
}

const px = (name: string): number => parseFloat(String(BOX_OFFICE.primitive[name].value));
const sizes = (names: readonly string[]) => names.map((name) => ({ id: String(px(name)), label: `${px(name)}px` }));

export const CORNER_CHOICES = {
  outer: sizes(["radius.sm", "radius.md", "radius.lg", "radius.xl"]),
  pad: sizes(["space.2", "space.3", "space.4"]),
  rule: [
    { id: "minus", label: "Outer minus padding" },
    { id: "same", label: "Same as outer" },
  ],
};

export const CORNER_START: CornerState = { outer: px("radius.lg"), pad: px("space.2"), rule: "minus" };

export function cornerState(values: Readonly<Record<string, string>>): CornerState {
  return {
    outer: Number(values.outer ?? CORNER_START.outer),
    pad: Number(values.pad ?? CORNER_START.pad),
    rule: values.rule ?? CORNER_START.rule,
  };
}

export function cornerOf(s: CornerState): Corner {
  return { outer: s.outer, pad: s.pad, inner: s.rule === "same" ? s.outer : Math.max(0, s.outer - s.pad) };
}

export function cornerGap({ outer, pad, inner }: Corner): number {
  return pad * Math.SQRT2 + (Math.SQRT2 - 1) * (inner - outer);
}

const short = (v: number): string => `${Number(v.toFixed(1))}px`;

export function measures(c: Corner): { id: string; label: string; value: string }[] {
  return [
    { id: "r-outer", label: "Outer radius", value: short(c.outer) },
    { id: "r-pad", label: "Padding", value: short(c.pad) },
    { id: "r-inner", label: "Inner radius", value: short(c.inner) },
    { id: "r-side", label: "Gap along the side", value: short(c.pad) },
    { id: "r-corner", label: "Gap at the corner", value: short(cornerGap(c)) },
  ];
}

export const VIEW = { width: 432, height: 264, zoom: 7, x: 88, y: 60 };

const at = (v: number): string => v.toFixed(1);

function shape(left: number, top: number, r: number): string {
  return `M${at(left)} ${VIEW.height + 4}V${at(top + r)}A${at(r)} ${at(r)} 0 0 1 ${at(left + r)} ${at(top)}H${VIEW.width + 4}V${VIEW.height + 4}Z`;
}

const TICK = 4;

export interface Drawing {
  readonly outer: string;
  readonly inner: string;
  readonly marks: readonly { id: string; path: string; label: string; x: number; y: number; end?: boolean; circle?: { x: number; y: number; r: number } }[];
}

export function drawing(c: Corner): Drawing {
  const { zoom, x, y } = VIEW;
  const [R, p, r] = [c.outer * zoom, c.pad * zoom, c.inner * zoom];
  const cut = 1 - Math.SQRT1_2;
  const from = { x: x + R * cut, y: y + R * cut };
  const to = { x: x + p + r * cut, y: y + p + r * cut };
  const out = { x: x + R, y: y + R };
  const mid = { x: x + p + r, y: y + p + r };
  const side = VIEW.width - 74;
  return {
    outer: shape(x, y, R),
    inner: shape(x + p, y + p, r),
    marks: [
      {
        id: "r-outer",
        path: `M${at(out.x)} ${at(out.y)}V${y}M${at(out.x - TICK)} ${at(out.y)}h${TICK * 2}`,
        label: short(c.outer),
        x: out.x + 7,
        y: y - 14,
        circle: { x: out.x, y: out.y, r: R },
      },
      {
        id: "r-inner",
        path: `M${at(mid.x)} ${at(mid.y)}H${at(x + p)}M${at(mid.x)} ${at(mid.y - TICK)}v${TICK * 2}`,
        label: short(c.inner),
        x: mid.x + 10,
        y: mid.y,
        circle: { x: mid.x, y: mid.y, r },
      },
      {
        id: "r-side",
        path: `M${side} ${y}V${at(y + p)}M${side - TICK} ${y}h${TICK * 2}M${side - TICK} ${at(y + p)}h${TICK * 2}`,
        label: short(c.pad),
        x: side + 11,
        y: y + p / 2,
      },
      {
        id: "r-corner",
        path: `M${x - 22} ${y - 22}L${at(from.x)} ${at(from.y)}L${at(to.x)} ${at(to.y)}M${at(from.x - 3)} ${at(from.y + 3)}l6 -6M${at(to.x - 3)} ${at(to.y + 3)}l6 -6`,
        label: short(cornerGap(c)),
        x: x - 28,
        y: y - 22,
        end: true,
      },
    ],
  };
}
