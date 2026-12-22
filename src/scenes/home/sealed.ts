import { LatheGeometry, Vector2, type Mesh } from "three";
import { ring } from "../../scene/kit";
import type { CustomBuild, Kit, PieceSpec } from "../../scene/types";
import { boxAt, cylinderAt, rectXZ, smooth } from "../commiq/draw";

export type SealedModel = "case" | "jar";

const TINT = 0.12;
const PLINTH = 0.1;
const LABEL_GAP = 0.45;
const CASE = { w: 4.0, h: 1.7, d: 2.8, margin: 0.14, inset: 0.03 };
const BARS = { count: 11, pitch: 0.29, w: 0.19, z: 0.55, max: 1.15 };
const TILES: readonly [number, number][] = [[-1.05, 0.95], [0, 0.95], [1.05, 0.95]];
const JAR = { r: 1.65, wall: 0.75, crown: 0.8, margin: 0.2, inset: 0.02, segments: 56, steps: 14 };
const SHELF: readonly [number, number, number][] = [
  [-0.84, 0.5, 0.42],
  [-0.28, 0.34, 0.6],
  [0.28, 0.56, 0.34],
  [0.84, 0.38, 0.5],
];
const PAIR = { from: 0.88, to: 0.3, seconds: 2.6, unsure: 5.2, lift: 0.4 };

function glassed(mesh: Mesh): void {
  mesh.userData.veil = true;
}

function buildCase(kit: Kit): CustomBuild {
  const { w, h, d, margin, inset } = CASE;
  kit.solid(boxAt(w + margin * 2, PLINTH, d + margin * 2, 0, 0, 0), { tone: 0.24 });
  kit.solid(boxAt(3.3, 1.35, 0.12, 0, PLINTH, -0.85), { tone: 0.3, noEdges: true });
  for (const [x, y] of TILES) kit.solid(boxAt(0.8, 0.5, 0.1, x, y - 0.25, -0.74), { tone: 0.85, noEdges: true });
  const lamps = TILES.map(([x, y]) => kit.indicator([x, y, -0.6], { size: 0.17 }));

  const bars = Array.from({ length: BARS.count }, (_, i) =>
    kit.solid(boxAt(BARS.w, 1, 0.26, (i - (BARS.count - 1) / 2) * BARS.pitch, 0, 0), { tone: 1, at: [0, PLINTH, BARS.z], noEdges: true }),
  );
  let turn = 0;
  let wait = 1;
  kit.animate((dt, time) => {
    const speech = 0.35 + 0.65 * smooth(Math.min(Math.max(Math.sin(time * 0.7) + 0.6, 0), 1));
    bars.forEach((bar, i) => {
      const envelope = Math.cos(((i / (BARS.count - 1)) * 2 - 1) * 1.25);
      const wave = 0.5 + 0.5 * Math.sin(time * 5.1 + i * 1.7) * Math.sin(time * 2.3 + i * 0.9);
      bar.scale.y = 0.12 + BARS.max * envelope * wave * speech;
    });
    wait -= dt;
    if (wait > 0) return;
    wait = 1.4;
    lamps[turn++ % lamps.length].pulse(1);
  });

  glassed(kit.solid(boxAt(w - inset * 2, h - inset, d - inset * 2, 0, PLINTH, 0), { glass: true, tone: 0.3, noEdges: true }));
  const [x, z] = [w / 2, d / 2];
  const posts = [[-x, -z], [x, -z], [x, z], [-x, z]].flatMap(([px, pz]) => [px, PLINTH, pz, px, PLINTH + h, pz]);
  kit.lines([...rectXZ(-x, -z, x, z, PLINTH + h), ...rectXZ(-x, -z, x, z, PLINTH + 0.004), ...posts], { opacity: 0.8 });
  return { top: PLINTH + h };
}

function jarProfile(r: number): Vector2[] {
  const cap = Array.from({ length: JAR.steps + 1 }, (_, i) => {
    const a = (i / JAR.steps) * (Math.PI / 2);
    return new Vector2(Math.cos(a) * r, JAR.wall + Math.sin(a) * r * JAR.crown);
  });
  return [new Vector2(r, 0), ...cap];
}

function buildJar(kit: Kit): CustomBuild {
  const { r, wall, crown, margin, inset, segments } = JAR;
  const peak = PLINTH + wall + r * crown;
  kit.solid(cylinderAt(r + margin, PLINTH, 0, 0, 0, segments), { tone: 0.24, edgeAngle: 40 });
  const sides = [-1, 1].map((side) =>
    SHELF.map(([z, w, h]) => kit.solid(boxAt(w, h, 0.42, 0, 0, 0), { tone: side < 0 ? 0.95 : 0.8, at: [side * PAIR.from, PLINTH, z], noEdges: true })),
  );
  const lamps = SHELF.map(([z, , h]) => kit.indicator([0, PLINTH + h * 0.6, z], { size: 0.2 }));
  const ask = kit.indicator([0, PLINTH + 1.15, 0], { size: 0.2 });

  let pair = 0;
  let round = 0;
  let t = 0;
  let met = false;
  kit.animate((dt) => {
    const unsure = round % 3 === 2;
    const seconds = unsure ? PAIR.unsure : PAIR.seconds;
    t += dt / seconds;
    const near = smooth(Math.min(t * (unsure ? 5 : 2.6), 1)) * (1 - smooth(Math.max((t - 0.75) * 4, 0)));
    sides.forEach((row, s) => {
      const box = row[pair];
      box.position.x = (s === 0 ? -1 : 1) * (PAIR.from + (PAIR.to - PAIR.from) * near);
      box.position.y = PLINTH + (unsure ? near * PAIR.lift : 0);
    });
    if (unsure && t > 0.2 && t < 0.62) ask.pulse(0.55 + 0.45 * Math.sin(t * 40));
    if (!met && t > (unsure ? 0.66 : 0.42)) {
      met = true;
      lamps[pair].pulse(1);
    }
    if (t < 1) return;
    t = 0;
    met = false;
    round++;
    pair = (pair + 1) % SHELF.length;
  });

  glassed(kit.solid(new LatheGeometry(jarProfile(r - inset), segments).translate(0, PLINTH, 0), { glass: true, tone: 0.3, noEdges: true }));
  kit.lines(ring(r, PLINTH + 0.006, segments), { opacity: 0.8 });
  kit.solid(cylinderAt(0.16, 0.14, 0, peak - 0.03, 0, 20), { tone: 0.6, edgeAngle: 40 });
  return { top: peak + 0.12 };
}

export const sealed: Readonly<Record<SealedModel, Pick<PieceSpec, "shape" | "labelAt" | "tint">>> = {
  case: { tint: TINT, shape: { kind: "custom", build: buildCase }, labelAt: [-CASE.w / 2 - CASE.margin + 0.1, 0.02, CASE.d / 2 + CASE.margin + LABEL_GAP] },
  jar: { tint: TINT, shape: { kind: "custom", build: buildJar }, labelAt: [-JAR.r, 0.02, JAR.r + LABEL_GAP] },
};
