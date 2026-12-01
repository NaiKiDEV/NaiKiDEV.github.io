import { ExtrudeGeometry, Group, Shape, Vector3, type Mesh } from "three";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { boxAt, cylinderAt, rectXZ } from "./draw";
import { run } from "./layout";

const W = 2.3;
const D = 1.5;
const LOW = 0.22;
const HIGH = 0.7;
const SLOPE = Math.atan((HIGH - LOW) / D);
const FACE_Y = (LOW + HIGH) / 2;
const BUTTON = { x: -0.6, z: -0.05, r: 0.26, collar: 0.36 };
const READOUT = { x0: 0.05, x1: 0.95, z0: -0.5, z1: 0.2, bars: 7 };
const STATUS = ["handled", "failed", "interrupted", "invalid", "discarded"];

function faceToLocal(x: number, y: number, z: number): Vec3 {
  const p = new Vector3(x, y, z).applyAxisAngle(new Vector3(1, 0, 0), SLOPE);
  return [p.x, p.y + FACE_Y, p.z];
}

function wedge(): ExtrudeGeometry {
  const s = new Shape();
  s.moveTo(-D / 2, 0);
  s.lineTo(D / 2, 0);
  s.lineTo(D / 2, LOW);
  s.lineTo(-D / 2, HIGH);
  s.lineTo(-D / 2, 0);
  const g = new ExtrudeGeometry(s, { depth: W, bevelEnabled: false });
  g.rotateY(-Math.PI / 2).translate(W / 2, 0, 0);
  return g;
}

function barX(i: number): number {
  return READOUT.x0 + 0.08 + (i * (READOUT.x1 - READOUT.x0 - 0.16)) / (READOUT.bars - 1);
}

function buildReadout(kit: Kit, face: Group): Mesh[] {
  const w = READOUT.x1 - READOUT.x0;
  const d = READOUT.z1 - READOUT.z0;
  face.add(kit.solid(boxAt(w, 0.03, d, READOUT.x0 + w / 2, 0, READOUT.z0 + d / 2), { tone: 0.2 }));
  return Array.from({ length: READOUT.bars }, (_, i) => {
    const bar = kit.box([0.07, 1, 0.07], { tone: 0.9, noEdges: true });
    bar.position.set(barX(i), 0.03, READOUT.z0 + d * 0.55);
    bar.scale.y = 0.1;
    face.add(bar);
    return bar;
  });
}

function build(kit: Kit): CustomBuild {
  kit.solid(wedge(), { tone: 0.3 });
  const face = new Group();
  face.position.set(0, FACE_Y, 0);
  face.rotation.x = SLOPE;
  kit.group.add(face);

  face.add(kit.solid(cylinderAt(BUTTON.collar, 0.04, BUTTON.x, 0, BUTTON.z, 40), { tone: 0.46 }));
  const button = kit.solid(cylinderAt(BUTTON.r, 0.14, BUTTON.x, 0, BUTTON.z, 40), { tone: 0.8 });
  face.add(button);
  const bars = buildReadout(kit, face);
  const lampZ = 0.52;
  const lampLine = kit.lines(rectXZ(-0.95, lampZ - 0.09, 0.95, lampZ + 0.09, 0.002), { opacity: 0.5 });
  face.add(lampLine);
  const lamps = STATUS.map((_, i) => kit.indicator(faceToLocal(-0.8 + i * 0.4, 0.01, lampZ), { size: 0.06 }));
  const pushLamp = kit.indicator(faceToLocal(BUTTON.x, 0.15, BUTTON.z), { size: 0.08 });

  kit.inside("useQueue", faceToLocal(BUTTON.x, 0.15, BUTTON.z));
  kit.inside("useSelector", faceToLocal((READOUT.x0 + READOUT.x1) / 2, 0.3, READOUT.z0));
  kit.inside("CommandHandle", faceToLocal(-0.8, 0.02, lampZ + 0.1));

  const heights = bars.map(() => 0.1);
  let press = 0;
  let seenFailures = run.failures;
  kit.onDepart((flowId) => {
    if (flowId !== "command") return;
    press = 1;
    pushLamp.pulse(1);
  });
  kit.onArrive((flowId) => {
    if (flowId !== "state") return;
    heights.forEach((_, i) => (heights[i] = 0.06 + Math.random() * 0.36));
    lamps[0].pulse(0.9);
  });
  kit.animate((dt) => {
    if (run.failures !== seenFailures) {
      seenFailures = run.failures;
      lamps[1].pulse(1);
    }
    press = Math.max(press - dt * 4, 0);
    button.position.y = -0.08 * Math.sin(press * Math.PI);
    const k = 1 - Math.exp(-dt * 7);
    bars.forEach((bar, i) => (bar.scale.y += (heights[i] - bar.scale.y) * k));
  });
  return { top: HIGH + 0.2 };
}

export const hooksShape: PieceShape = { kind: "custom", build };

export const HOOKS_PORTS = {
  command: faceToLocal(BUTTON.x, 0.2, BUTTON.z),
  state: faceToLocal((READOUT.x0 + READOUT.x1) / 2, 0.3, (READOUT.z0 + READOUT.z1) / 2),
  failed: faceToLocal(-0.4, 0.04, 0.52),
} as const;
