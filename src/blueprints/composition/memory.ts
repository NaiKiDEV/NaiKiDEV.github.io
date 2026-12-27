import type { DrawPart } from "../kit/types";
import { Pen } from "../kit/lines";
import { labelOf } from "./layout";
import { defines } from "./model";
import { METHODS, type Method, type Scene } from "./scene";

const CHAR = 6.62;
const HAIR = "fill:none;stroke:var(--line-strong)";
const SOLID = "fill:none;stroke:var(--muted)";
const HELD = "held by Checkout";

export function codeSheet(scene: Scene): DrawPart {
  const { code, codeRan } = scene;
  const state = { code, codeRan };
  return {
    kind: "draw",
    id: "code",
    h: 45,
    state,
    draw(host, w, _h, was) {
      const before = was as typeof state | undefined;
      const pen = new Pen(host, Boolean(before));
      code.forEach((line, i) => {
        const text = line.trimStart();
        if (before && (before.code[i] !== line || (codeRan && !before.codeRan))) pen.wash(`wash-${i}`, -3, i * 15, w + 6, 15, "strong");
        else pen.put("rect", `wash-${i}`, { class: "bp-wash", x: -3, y: i * 15, width: w + 6, height: 15 });
        pen.text(`line-${i}`, (line.length - text.length) * CHAR, i * 15 + 11, text, { tone: codeRan ? undefined : "muted" });
      });
      pen.sweep();
    },
  };
}

interface Layer {
  readonly name: string;
  readonly methods: string;
  readonly ran: boolean;
}

interface Whole {
  readonly key: string;
  readonly id: number;
  readonly layers: readonly Layer[];
}

const BAND = 38;
const HEAD = 24;

function drawWhole(pen: Pen, w: number, whole: Whole, before: Whole | undefined): void {
  const group = pen.group(`object-${whole.key}`);
  const fresh = before?.key !== whole.key;
  const h = HEAD + whole.layers.length * BAND;
  group.put("rect", "box", { x: 0.5, y: 0.5, width: w - 1, height: h, style: SOLID });
  group.text("id", 10, 16, String(whole.id), { tone: "strong" });
  group.text("held", w - 10, 16, HELD, { end: true, tone: "read" });
  whole.layers.forEach((layer, i) => {
    const y = HEAD + i * BAND;
    const lit = layer.ran && !before?.layers[i]?.ran && !fresh;
    if (lit) group.wash(`wash-${i}`, 1, y, w - 2, BAND, "strong");
    else group.put("rect", `wash-${i}`, { class: "bp-wash", x: 1, y, width: w - 2, height: BAND });
    group.line(`cut-${i}`, `M1 ${y + 0.5}H${w - 1}`, "stroke:var(--line-strong);stroke-dasharray:3 3");
    group.text(`name-${i}`, 10, y + 16, layer.name);
    group.text(`methods-${i}`, 10, y + 31, layer.methods, { tone: layer.ran ? undefined : "muted" });
  });
  group.sweep();
  if (fresh) pen.enter(group.host, 0, 10);
}

function oneObject(scene: Scene): DrawPart {
  const { current } = scene;
  const old = scene.refs.find((r) => r.old);
  const ran = (piece: string, method: Method): boolean => (scene.ran.get(`${piece}.${method}`)?.calls ?? 0) > 0;
  const whole: Whole | null = current
    ? {
        key: `${current.id}-${current.as}`,
        id: current.id,
        layers: current.chain.map((piece) => ({
          name: labelOf(scene.variant, piece),
          methods: METHODS.filter((m) => defines(scene.variant, piece, m)).join(", "),
          ran: METHODS.some((m) => ran(piece, m)),
        })),
      }
    : null;
  const state = { whole, old: old ? { id: old.id, as: old.as } : null };
  return {
    kind: "draw",
    id: "memory",
    h: 173,
    state,
    draw(host, w, h, was) {
      const before = was as typeof state | undefined;
      const pen = new Pen(host, Boolean(before));
      if (whole) drawWhole(pen, w, whole, before?.whole ?? undefined);
      else {
        pen.put("rect", "none", { x: 0.5, y: 0.5, width: w - 1, height: HEAD, style: `${HAIR};stroke-dasharray:3 3` });
        pen.text("none-text", 10, 16, "no order yet", { tone: "muted" });
      }
      if (state.old) {
        const fresh = !pen.has("old");
        const group = pen.group("old");
        const y = h - HEAD - 1;
        group.put("rect", "box", { x: 0.5, y: y + 0.5, width: w - 1, height: HEAD, style: `${HAIR};stroke-dasharray:3 3` });
        group.text("name", 10, y + 16, `${state.old.id} ${state.old.as}`, { tone: "muted" });
        group.line("cut", `M8 ${y + 12.5}H${12 + (state.old.as.length + 5) * CHAR}`, "stroke:var(--muted)");
        group.text("note", w - 10, y + 16, "dropped", { end: true, tone: "muted" });
        group.sweep();
        if (fresh) pen.enter(group.host, 0, -24);
      }
      pen.sweep();
    },
  };
}

const INSET = 14;
const TOP = 54;

function nested(scene: Scene): DrawPart {
  const levels = ["member", "online", "order"].map((piece, i) => ({
    piece,
    depth: i,
    name: labelOf(scene.variant, piece),
    built: scene.built.has(piece),
    held: scene.refs.some((r) => !r.old && r.chain[0] === piece),
  }));
  const seats = scene.slots.filter((s) => s.state === "in").map((s) => s.name);
  const state = { levels, seats, id: scene.current?.id ?? null };
  return {
    kind: "draw",
    id: "memory",
    h: 409,
    state,
    draw(host, w, h, was) {
      const before = was as typeof state | undefined;
      const pen = new Pen(host, Boolean(before));
      for (const level of levels) {
        const { piece, depth } = level;
        const x = depth * INSET;
        const y = depth * TOP;
        const width = w - 2 * x;
        const height = h - y - x - 1;
        if (!level.built) {
          pen.put("rect", `ghost-${piece}`, { x: x + 0.5, y: y + 0.5, width: width - 1, height, style: `${HAIR};stroke-dasharray:3 3;opacity:0.45` });
          continue;
        }
        const fresh = !pen.has(`object-${piece}`);
        const group = pen.group(`object-${piece}`);
        group.put("rect", "box", { x: x + 0.5, y: y + 0.5, width: width - 1, height, style: level.held ? "fill:none;stroke:var(--bp-read)" : SOLID });
        group.text("name", x + 10, y + 19, level.name, { tone: "strong" });
        if (piece !== "order") group.text("holds", x + 10, y + 36, `holds ${levels[depth + 1]!.name}`);
        else if (state.id) group.text("holds", x + 10, y + 36, String(state.id));
        if (level.held) {
          const label = group.text("held", x + width - 10, y + 19, HELD, { end: true, tone: "read" });
          const was = before?.levels.find((l) => l.piece === piece);
          if (was && !was.held && !fresh) group.enter(label, 0, 8);
        }
        group.sweep();
        if (fresh) pen.enter(group.host, 0, 10);
      }
      const left = 2 * INSET + 10;
      const top = 2 * TOP + 48;
      const size = { w: (w - 2 * left - 8) / 2, h: (h - top - 2 * INSET - 11 - 24) / 4 };
      for (let i = 0; i < 8; i++) {
        const x = left + (i % 2) * (size.w + 8);
        const y = top + Math.floor(i / 2) * (size.h + 8);
        const name = seats[i];
        const box = pen.put("rect", `seat-${i}`, { x: x + 0.5, y: y + 0.5, width: size.w - 1, height: size.h - 1, style: name ? "fill:color-mix(in srgb, var(--bp-write) 26%, transparent);stroke:var(--bp-write);opacity:1" : `${HAIR};opacity:0.6` });
        const text = pen.text(`seat-name-${i}`, x + size.w / 2, y + size.h / 2 + 4, name ?? "", { middle: true });
        if (before && name && !before.seats[i]) for (const el of [box, text]) pen.enter(el, 0, -8);
      }
      pen.sweep();
    },
  };
}

export const memory = (scene: Scene): DrawPart => (scene.variant === "wrap" ? nested(scene) : oneObject(scene));
