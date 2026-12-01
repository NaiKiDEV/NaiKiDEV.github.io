import { ExtrudeGeometry, Group, Shape, type BufferGeometry } from "three";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { approach, arcXY, boxAt, circleXY, hline, merge, notchedOutline, rectXY, type Lamp } from "./draw";
import { shared } from "./layout";

const TRAY = { w: 2.3, h: 0.12, d: 3.0, wall: 0.06, side: 0.42, front: 0.16 };
const CARD = { w: 1.8, h: 1.1, t: 0.035, notch: 0.13, tabW: 0.36, tabH: 0.13, upright: -0.06, fan: 0.62 };
const SKINS = ["ability", "button", "card", "cooldown", "dialogue", "keyhint", "menu", "meter", "modal", "panel", "skilltree", "tabs", "ticker", "toast", "tooltip", "statchip", "banner"] as const;
const HARVEST_ORDER: Record<number, number> = { 15: 1, 16: 2 };
const TAB_X = [-0.55, 0, 0.55];
const PITCH = 0.1;
const FILE_Z = -0.55;
const LIFT = 0.55;
const SUNK = -1.35;
const FACE = CARD.t / 2 + 0.003;

type Skin = (typeof SKINS)[number];

export const SKINS_PORTS = {
  classes: [-TRAY.w / 2 + 0.1, 1.45, -0.7] as Vec3,
  vars: [-TRAY.w / 2 - 0.04, 0.32, 0.55] as Vec3,
  drop: [0, 1.3, 0.75] as Vec3,
};

interface Card {
  holder: Group;
  lift: number;
  hold: number;
  sink: number;
  needs: number;
  lamp: Lamp;
}

function cardGeometry(tabX: number): BufferGeometry {
  const [x0, x1, y1] = [-CARD.w / 2, CARD.w / 2, CARD.h];
  const [t0, t1] = [tabX - CARD.tabW / 2, tabX + CARD.tabW / 2];
  const s = new Shape();
  s.moveTo(x0, 0);
  s.lineTo(x1, 0);
  s.lineTo(x1, y1 - CARD.notch);
  s.lineTo(x1 - CARD.notch, y1);
  s.lineTo(t1, y1);
  s.lineTo(t1 - 0.04, y1 + CARD.tabH);
  s.lineTo(t0 + 0.04, y1 + CARD.tabH);
  s.lineTo(t0, y1);
  s.lineTo(x0, y1);
  s.lineTo(x0, 0);
  return new ExtrudeGeometry(s, { depth: CARD.t, bevelEnabled: false }).translate(0, 0, -CARD.t / 2);
}

function glyph(skin: Skin): number[] {
  const z = FACE;
  const y = CARD.h - 0.32;
  switch (skin) {
    case "ability":
    case "cooldown":
      return [...circleXY(-0.45, y, 0.16, z, 20), ...arcXY(-0.45, y, 0.11, Math.PI / 2, -Math.PI * 1.3, z), ...hline(-0.15, 0.5, y, z)];
    case "button":
    case "keyhint":
    case "tooltip":
      return [...notchedOutline(-0.2, y, 0.9, 0.24, 0.07, z), ...hline(-0.5, 0.1, y, z)];
    case "meter":
    case "ticker":
      return [...rectXY(-0.7, y - 0.07, 0.6, y + 0.07, z), ...hline(-0.66, 0.15, y, z), ...hline(-0.66, 0.15, y - 0.03, z), ...hline(-0.66, 0.15, y + 0.03, z)];
    case "statchip":
      return [...notchedOutline(-0.45, y, 0.5, 0.22, 0.05, z), ...notchedOutline(0.15, y, 0.5, 0.22, 0.05, z), ...hline(-0.6, -0.35, y, z), ...hline(0.0, 0.3, y, z)];
    case "banner":
      return [...hline(-0.75, -0.42, y, z), ...hline(0.42, 0.75, y, z), ...hline(-0.3, -0.18, y, z), ...hline(-0.1, 0.02, y, z), ...hline(0.1, 0.3, y, z)];
    default:
      return [...notchedOutline(-0.05, y - 0.04, 1.3, 0.38, 0.08, z), ...hline(-0.6, -0.25, y + 0.07, z), ...hline(-0.6, 0.35, y - 0.06, z)];
  }
}

function tray(kit: Kit): void {
  const { w, h, d, wall, side, front } = TRAY;
  kit.solid(
    merge([
      boxAt(w, h, d, 0, 0, 0),
      boxAt(wall, side, d, -w / 2 + wall / 2, h, 0),
      boxAt(wall, side, d, w / 2 - wall / 2, h, 0),
      boxAt(w, side, wall, 0, h, -d / 2 + wall / 2),
      boxAt(w, front, wall, 0, h, d / 2 - wall / 2),
    ]),
    { tone: 0.4 },
  );
}

function cardZ(i: number): number {
  return FILE_Z + (i - (SKINS.length - 1) / 2) * PITCH;
}

function cardLean(i: number): number {
  return CARD.upright + CARD.fan * Math.pow(i / (SKINS.length - 1), 1.6);
}

export function cardTopLocal(index: number): Vec3 {
  const lean = cardLean(index);
  const top = CARD.h + CARD.tabH;
  return [TAB_X[index % TAB_X.length], TRAY.h + 0.02 + LIFT + top * Math.cos(lean), cardZ(index) + top * Math.sin(lean)];
}

function cards(kit: Kit): Card[] {
  return SKINS.map((skin, i) => {
    const holder = new Group();
    holder.position.set(0, TRAY.h + 0.02, cardZ(i));
    holder.rotation.x = cardLean(i);
    kit.group.add(holder);
    const tabX = TAB_X[i % TAB_X.length];
    const card = kit.solid(cardGeometry(tabX), { tone: i in HARVEST_ORDER ? 0.82 : 0.7, edgeAngle: 40 });
    holder.add(card);
    holder.add(kit.lines(glyph(skin), { opacity: 0.75 }));
    const lamp = kit.indicator([TRAY.w / 2 - TRAY.wall / 2, TRAY.h + TRAY.side + 0.03, cardZ(i)], { size: 0.04 });
    return { holder, lift: 0, hold: 0, sink: 0, needs: HARVEST_ORDER[i] ?? 0, lamp };
  });
}

function build(kit: Kit): CustomBuild {
  tray(kit);
  const file = cards(kit);
  const inlet = kit.indicator([-TRAY.w / 2 + TRAY.wall / 2, TRAY.h + TRAY.side + 0.03, SKINS_PORTS.vars[2]], { size: 0.05 });
  const tabTop = CARD.h + CARD.tabH + 0.1;
  const label = (name: string, i: number): void => {
    const lean = file[i].holder.rotation.x;
    kit.inside(name, [TAB_X[i % TAB_X.length], TRAY.h + tabTop * Math.cos(lean), cardZ(i) + tabTop * Math.sin(lean)]);
  };
  label("button", 1);
  label("meter", 7);
  label("skill tree", 10);
  label("stat chip", 15);
  label("banner", 16);

  kit.onArrive((flowId) => {
    if (flowId === "vars") inlet.pulse(0.9);
    if (flowId !== "classes") return;
    const index = shared.classQueue.shift() ?? Math.floor(Math.random() * file.length);
    const card = file[index];
    if (!card || shared.harvested < card.needs) return;
    card.hold = 0.7;
    card.lamp.pulse(1);
  });

  kit.animate((dt) => {
    file.forEach((card, i) => {
      card.hold = Math.max(card.hold - dt, i === shared.pair ? 0.2 : 0);
      card.lift = approach(card.lift, card.hold > 0 ? 1 : 0, dt * 3.2);
      const sunk = shared.harvested < card.needs;
      card.sink = approach(card.sink, sunk ? 1 : 0, dt * (sunk ? 1.2 : 0.9));
      const e = card.lift * card.lift * (3 - 2 * card.lift);
      card.holder.position.y = TRAY.h + 0.02 + e * LIFT + card.sink * SUNK;
      card.holder.visible = card.sink < 0.98;
    });
  });
  return { top: TRAY.h + CARD.h + CARD.tabH };
}

export const skinsShape: PieceShape = { kind: "custom", build };
