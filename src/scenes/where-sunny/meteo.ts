
import { CylinderGeometry, Group, SphereGeometry, type BufferGeometry } from "three";
import { ring } from "../../scene/kit";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { boxAt, circleY, cylinderAt, merge, type Lamp } from "./draw";

const DECK = { r: 1.75, h: 0.14 };
const KEEL = { r: 1.25, bottom: 0.5, h: 0.34 };
const MAST = { r: 0.045, h: 1.55, z: -0.6 };
const CUPS = { arm: 0.48, r: 0.13, y: MAST.h + 0.08 };
const SCREEN = { w: 0.46, h: 0.4, d: 0.36, legs: 0.32, x: -0.8, z: -0.2 };
const VANE_Y = 1.18;
const PORT = { r: 0.16, h: 0.34, y: -0.12, at: 1.97 };
const PORTS = [
  { name: "forecast", angle: -0.84 },
  { name: "air quality", angle: -0.42 },
  { name: "marine", angle: 0 },
  { name: "archive", angle: 0.42 },
  { name: "geocoding", angle: 0.84 },
] as const;
const SPIN = 2.6;

const portAt = (angle: number, r: number, y: number): Vec3 => [Math.sin(angle) * r, y, Math.cos(angle) * r];

function platform(): BufferGeometry {
  const parts: BufferGeometry[] = [
    cylinderAt(DECK.r, DECK.h, 0, 0, 0, 56),
    new CylinderGeometry(KEEL.r, KEEL.bottom, KEEL.h, 40, 1).translate(0, -KEEL.h / 2, 0),
    cylinderAt(MAST.r, MAST.h, 0, DECK.h, MAST.z, 12),
    cylinderAt(0.14, 0.05, 0, DECK.h, MAST.z, 20),
  ];
  for (const p of PORTS) {
    const [x, , z] = portAt(p.angle, PORT.at, 0);
    parts.push(cylinderAt(PORT.r, PORT.h, x, PORT.y, z, 24));
    parts.push(boxAt(0.08, 0.06, PORT.at - DECK.r + 0.04, 0, 0.04, 0).translate(0, 0, (DECK.r + PORT.at) / 2 - 0.04).rotateY(p.angle));
  }
  return merge(parts);
}

function anemometer(): BufferGeometry {
  const parts: BufferGeometry[] = [cylinderAt(0.06, 0.1, 0, -0.05, 0, 16)];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    parts.push(boxAt(CUPS.arm, 0.022, 0.022, CUPS.arm / 2, -0.011, 0).rotateY(a));
    const cup = new SphereGeometry(CUPS.r, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).translate(CUPS.arm, 0, 0).rotateY(a);
    parts.push(cup);
  }
  return merge(parts);
}

function instrumentScreen(): BufferGeometry {
  const { w, h, d, legs, x, z } = SCREEN;
  const parts = [boxAt(w, h, d, x, DECK.h + legs, z), boxAt(w + 0.08, 0.04, d + 0.08, x, DECK.h + legs + h, z)];
  for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) parts.push(boxAt(0.035, legs, 0.035, x + dx * (w / 2 - 0.03), DECK.h, z + dz * (d / 2 - 0.03)));
  return merge(parts);
}

function louvres(): number[] {
  const { w, h, d, legs, x, z } = SCREEN;
  const out: number[] = [];
  for (let y = DECK.h + legs + 0.05; y < DECK.h + legs + h - 0.02; y += 0.05) {
    out.push(x - w / 2 + 0.03, y, z + d / 2 + 0.002, x + w / 2 - 0.03, y, z + d / 2 + 0.002);
    out.push(x + w / 2 + 0.002, y, z - d / 2 + 0.03, x + w / 2 + 0.002, y, z + d / 2 - 0.03);
  }
  return out;
}

function vane(): BufferGeometry {
  return merge([
    boxAt(0.62, 0.03, 0.03, 0.05, -0.015, 0),
    boxAt(0.2, 0.16, 0.012, -0.22, -0.02, 0),
    new CylinderGeometry(0, 0.05, 0.12, 4, 1).rotateZ(-Math.PI / 2).translate(0.41, 0, 0),
  ]);
}

function build(kit: Kit): CustomBuild {
  kit.solid(platform(), { tone: 0.52, edgeAngle: 35 });
  kit.solid(instrumentScreen(), { tone: 0.8 });
  kit.lines(louvres(), { opacity: 0.55 });
  kit.lines(ring(DECK.r * 0.82, DECK.h + 0.003, 64), { opacity: 0.4 });
  kit.lines(
    PORTS.flatMap((p) => {
      const [x, , z] = portAt(p.angle, PORT.at, 0);
      return circleY(x, PORT.y + PORT.h + 0.003, z, PORT.r * 0.68, 20);
    }),
    { opacity: 0.8 },
  );

  const cups = new Group();
  cups.position.set(0, DECK.h + CUPS.y, MAST.z);
  cups.add(kit.solid(anemometer(), { tone: 0.75, noEdges: true }));
  kit.group.add(cups);
  const wind = new Group();
  wind.position.set(0, DECK.h + VANE_Y, MAST.z);
  wind.add(kit.solid(vane(), { tone: 0.7 }));
  kit.group.add(wind);

  const lamps: Lamp[] = PORTS.map((p) => kit.indicator(portAt(p.angle, PORT.at + PORT.r, PORT.y + PORT.h * 0.6), { size: 0.05 }));
  PORTS.forEach((p) => kit.inside(p.name, portAt(p.angle, PORT.at, PORT.y + PORT.h + 0.15)));

  kit.onArrive((flowId) => {
    if (flowId === "batches") lamps[0].pulse(1);
  });
  let t = 0;
  kit.animate((dt) => {
    t += dt;
    cups.rotation.y += dt * SPIN;
    wind.rotation.y = 0.5 + Math.sin(t * 0.37) * 0.25 + Math.sin(t * 1.1) * 0.06;
  });
  return { top: DECK.h + CUPS.y + 0.1 };
}

export const meteoShape: PieceShape = { kind: "custom", build };

export const METEO_PORT: Vec3 = portAt(PORTS[0].angle, PORT.at, PORT.y - 0.04);
