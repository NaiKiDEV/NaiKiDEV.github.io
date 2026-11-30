
import type { Mesh } from "three";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { boxAt, merge } from "./draw";

const TRAY = { w: 1.72, d: 1.04, h: 0.2, wall: 0.04, floor: 0.05 };
const CARDS = 14;
const CARD = { t: 0.034, d: 0.84 };
const PITCH = (TRAY.w - 0.22) / (CARDS - 1);
const LIFT = 0.22;
const READ_RATE = 1.6;

const heightOf = (k: number): number => 0.26 + 0.92 / (1 + k * 0.42);
const cardX = (k: number): number => -TRAY.w / 2 + 0.11 + k * PITCH;

function build(kit: Kit): CustomBuild {
  const { w, d, h, wall, floor } = TRAY;
  kit.solid(
    merge([
      boxAt(w, floor, d, 0, 0, 0),
      boxAt(w, h, wall, 0, 0, -d / 2 + wall / 2),
      boxAt(w, h, wall, 0, 0, d / 2 - wall / 2),
      boxAt(wall, h, d - wall * 2, -w / 2 + wall / 2, 0, 0),
      boxAt(wall, h, d - wall * 2, w / 2 - wall / 2, 0, 0),
      boxAt(w - wall * 2, 0.03, 0.03, 0, floor + 0.04, 0),
    ]),
    { tone: 0.3 },
  );

  const cards: Mesh[] = [];
  for (let k = 0; k < CARDS; k++) {
    const ch = heightOf(k);
    const tabZ = [-0.22, 0, 0.22][k % 3];
    const card = kit.solid(merge([boxAt(CARD.t, ch, CARD.d, 0, 0, 0), boxAt(CARD.t, 0.07, 0.2, 0, ch, tabZ)]), {
      at: [cardX(k), floor, 0],
      tone: 0.78,
    });
    cards.push(card);
  }
  const lamp = kit.indicator([w / 2 - 0.16, h, d / 2], { size: 0.05 });

  let read = 0;
  let last = -1;
  kit.animate((dt) => {
    read = (read + dt * READ_RATE) % CARDS;
    const k = Math.floor(read);
    const phase = read - k;
    cards.forEach((card, i) => {
      card.position.y = floor + (i === k ? LIFT * Math.sin(phase * Math.PI) : 0);
    });
    if (k !== last) lamp.pulse(k === 0 ? 1 : 0.3);
    last = k;
  });
  return { top: floor + heightOf(0) + 0.07 };
}

export const citiesShape: PieceShape = { kind: "custom", build };

export const CITIES_OUT: Vec3 = [TRAY.w / 2 + 0.02, 0.5, 0];
