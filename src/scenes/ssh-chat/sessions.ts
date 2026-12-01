import type { Mesh } from "three";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { boxAt, cylinderAt, liveLines, merge, rectXY, seeded, smooth, type Lamp } from "./draw";
import { chat } from "./state";

const SCREENS = [-1.44, -0.48, 0.48, 1.44];
const BENCH = { w: 4.1, h: 0.12, d: 1.3 };
const BODY = { w: 0.86, h: 0.76, d: 0.1, y: 0.22, z: 0.02 };
const FACE_Z = BODY.z + BODY.d / 2 + 0.003;
const TEXT = { x0: -0.35, x1: 0.35, bottom: 0.38, top: 0.9, input: 0.3 };
const ROW = 0.068;
const ROWS = 8;
const SLOT = { y: BODY.y + BODY.h, w: 0.3, d: 0.24, wall: 0.025, h: 0.09 };
const CUBE = 0.14;
const BUS = { y: 1.32, z: -0.45, x0: -1.85, x1: 2.0, r: 0.05 };
const BUS_SPEED = 7;
const PULL_DELAY = 0.3;
const SLOW_DELAY = 2.8;
const PATTERNS = 24;

interface Screen {
  x: number;
  lines: ReturnType<typeof liveLines>;
  shown: number;
  scroll: number;
  full: boolean;
  wait: number;
  signal: Mesh;
  fill: number;
  bounce: Mesh;
  bounceT: number;
  slotLamp: Lamp;
  inputLamp: Lamp;
}

const patterns: number[][] = Array.from({ length: PATTERNS }, (_, i) => {
  const rand = seeded(101 + i * 13);
  const out: number[] = [0, 0.05 + rand() * 0.06];
  let x = out[1] + 0.05;
  const end = 0.25 + rand() * 0.39;
  while (x < end) {
    const w = Math.min(0.025 + rand() * 0.08, end - x);
    out.push(x, x + w);
    x += w + 0.025;
  }
  return out;
});

function textPoints(screen: Screen): number[] {
  const out = rectXY(TEXT.x0 - 0.02, TEXT.input - 0.035, TEXT.x1 + 0.02, TEXT.top + 0.02, FACE_Z);
  out.push(TEXT.x0, TEXT.input + 0.035, FACE_Z, TEXT.x1, TEXT.input + 0.035, FACE_Z);
  const head = Math.floor(screen.scroll);
  for (let m = head + 1; m >= head - ROWS; m--) {
    const y = TEXT.bottom + (screen.scroll - m) * ROW;
    if (y < TEXT.bottom - 1e-3 || y > TEXT.top) continue;
    const segs = patterns[((m % PATTERNS) + PATTERNS) % PATTERNS];
    for (let s = 0; s < segs.length; s += 2) out.push(TEXT.x0 + segs[s], y, FACE_Z, TEXT.x0 + segs[s + 1], y, FACE_Z);
  }
  for (let i = 0; i < out.length; i += 3) out[i] += screen.x;
  return out;
}

function buildBody(kit: Kit): void {
  kit.solid(boxAt(BENCH.w, BENCH.h, BENCH.d, 0, 0, 0), { tone: 0.27 });
  const bodies = SCREENS.flatMap((x) => [boxAt(0.3, BODY.y - BENCH.h, 0.24, x, BENCH.h, BODY.z - 0.04), boxAt(BODY.w, BODY.h, BODY.d, x, BODY.y, BODY.z)]);
  kit.solid(merge(bodies), { tone: 0.34 });
  const faces = SCREENS.map((x) => boxAt(BODY.w - 0.08, BODY.h - 0.1, 0.012, x, BODY.y + 0.05, FACE_Z - 0.008));
  kit.solid(merge(faces), { tone: 0.08, noEdges: true, castShadow: false });
  const trays = SCREENS.flatMap((x) => [
    boxAt(SLOT.w, SLOT.wall, SLOT.d, x, SLOT.y, BODY.z),
    boxAt(SLOT.wall, SLOT.h, SLOT.d, x - SLOT.w / 2, SLOT.y, BODY.z),
    boxAt(SLOT.wall, SLOT.h, SLOT.d, x + SLOT.w / 2, SLOT.y, BODY.z),
    boxAt(SLOT.w, SLOT.h, SLOT.wall, x, SLOT.y, BODY.z - SLOT.d / 2),
  ]);
  kit.solid(merge(trays), { tone: 0.55 });
  const bus = kit.solid(cylinderAt(BUS.r, BUS.x1 - BUS.x0, 0, 0, 0, 14).rotateZ(-Math.PI / 2), { tone: 0.6, at: [BUS.x0, BUS.y, BUS.z] });
  bus.castShadow = true;
  const posts = [BUS.x0 + 0.1, BUS.x1 - 0.1].map((x) => boxAt(0.06, BUS.y - BENCH.h, 0.06, x, BENCH.h, BUS.z));
  kit.solid(merge(posts), { tone: 0.45 });
  const taps: number[] = [];
  for (const x of SCREENS) taps.push(x, BUS.y, BUS.z, x, SLOT.y + SLOT.h + 0.06, BODY.z - 0.02);
  kit.lines(taps, { opacity: 0.6 });
}

function makeScreen(kit: Kit, x: number, index: number): Screen {
  const lines = liveLines(kit, 90, { opacity: 1 });
  const signal = kit.box([CUBE, CUBE, CUBE], { tone: 0.92, at: [x, SLOT.y + SLOT.wall, BODY.z] });
  signal.visible = false;
  const bounce = kit.box([CUBE, CUBE, CUBE], { tone: 0.7, at: [x, SLOT.y + 0.3, BODY.z], castShadow: false });
  bounce.visible = false;
  const slotLamp = kit.indicator([x + SLOT.w / 2 + 0.06, SLOT.y + 0.04, BODY.z + SLOT.d / 2], { size: 0.05 });
  const inputLamp = kit.indicator([x + TEXT.x1 - 0.02, TEXT.input, FACE_Z + 0.004], { size: 0.04 });
  kit.inside(`session ${index + 1}`, [x, BODY.y + BODY.h / 2, FACE_Z]);
  return { x, lines, shown: chat.posted, scroll: chat.posted, full: false, wait: 0, signal, fill: 0, bounce, bounceT: 0, slotLamp, inputLamp };
}

function deliver(screen: Screen, index: number): void {
  if (screen.full) {
    screen.bounceT = 1;
    return;
  }
  screen.full = true;
  screen.wait = chat.slowSession === index ? SLOW_DELAY : PULL_DELAY;
  screen.slotLamp.pulse(1);
}

function animateScreen(screen: Screen, dt: number, motion: boolean): void {
  if (screen.full) {
    screen.wait -= dt;
    if (screen.wait <= 0) {
      screen.full = false;
      screen.shown = chat.posted;
    }
  }
  screen.fill += ((screen.full ? 1 : 0) - screen.fill) * (1 - Math.exp(-dt * 14));
  screen.signal.visible = screen.fill > 0.03;
  screen.signal.position.y = SLOT.y + SLOT.wall + (1 - screen.fill) * 0.25;
  screen.signal.scale.setScalar(Math.max(screen.fill, 0.001));
  if (screen.bounceT > 0) {
    screen.bounceT = Math.max(screen.bounceT - dt * 1.6, 0);
    const t = 1 - screen.bounceT;
    screen.bounce.visible = screen.bounceT > 0;
    screen.bounce.position.set(screen.x + t * 0.35, SLOT.y + 0.16 + Math.sin(t * Math.PI) * 0.22 - t * 0.2, BODY.z + t * 0.25);
    screen.bounce.scale.setScalar(Math.max(1 - smooth(t), 0.001));
  }
  const target = screen.shown;
  screen.scroll = motion ? screen.scroll + (target - screen.scroll) * (1 - Math.exp(-dt * 9)) : target;
  screen.lines.set(textPoints(screen));
}

function build(kit: Kit): CustomBuild {
  buildBody(kit);
  const screens = SCREENS.map((x, i) => makeScreen(kit, x, i));
  const busLamps = SCREENS.map((x) => kit.indicator([x, BUS.y + 0.07, BUS.z], { size: 0.05 }));
  const busEnd = kit.indicator([BUS.x1 + 0.04, BUS.y, BUS.z], { size: 0.06 });
  kit.inside("one-slot channel", [SCREENS[3] + 0.2, SLOT.y + 0.1, BODY.z]);
  const pulses: number[] = [];
  kit.onArrive((flowId) => {
    if (flowId === "nudge") {
      busEnd.pulse(1);
      pulses.push(BUS.x1);
    }
    if (flowId === "session") screens[0].inputLamp.pulse(1);
  });
  kit.onDepart((flowId) => {
    if (flowId !== "send") return;
    const pick = screens[Math.floor(Math.random() * screens.length)];
    pick.inputLamp.pulse(1);
  });
  kit.animate((dt) => {
    for (let p = pulses.length - 1; p >= 0; p--) {
      const before = pulses[p];
      const after = before - BUS_SPEED * dt;
      SCREENS.forEach((x, i) => {
        if (before >= x && after < x) {
          busLamps[i].pulse(0.8);
          deliver(screens[i], i);
        }
      });
      if (after < SCREENS[0] - 0.01) pulses.splice(p, 1);
      else pulses[p] = after;
    }
    for (const screen of screens) animateScreen(screen, dt, !kit.reducedMotion);
  });
  return { top: BUS.y + 0.1 };
}

export const sessionsShape: PieceShape = { kind: "custom", build };

export const SESSIONS_IN: Vec3 = [-BENCH.w / 2 - 0.05, 0.55, 0.2];
export const SESSIONS_SEND: Vec3 = [0.9, 0.5, -BENCH.d / 2 - 0.05];
export const SESSIONS_BUS: Vec3 = [BUS.x1 + 0.08, BUS.y, BUS.z];
export const SCREEN_FRAME = (index: number): { center: Vec3; w: number; h: number } => ({
  center: [SCREENS[index], BODY.y + BODY.h / 2, FACE_Z],
  w: BODY.w,
  h: BODY.h,
});
