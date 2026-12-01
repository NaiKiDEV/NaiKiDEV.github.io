import { Group } from "three";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { boxAt, cylinderAt, liveLines, merge, rectXZ, seeded, smooth, type Lamp } from "./draw";
import { profileControl } from "./state";

const TRAY = { w: 2.5, d: 1.6, h: 0.08, rim: 0.07 };
const SHEET = { w: 0.95, d: 1.2, t: 0.025 };
const STACK = { x: -0.55, sheets: 3 };
const STAGE = { x: 0.62 };
const SHEET_TOP = TRAY.h + STACK.sheets * (SHEET.t + 0.006);
const ROWS = 6;
const ROW_PITCH = 0.17;
const DRUM = { x: 1.05, z: 0.62, r: 0.13, w: 0.22 };
const NOTCH = (Math.PI * 2) / 12;
const PHASE = { write: 1.1, sync: 0.35, rename: 0.7, settle: 0.35 };

export const SHEET_ROW = (row: number): Vec3 => [STACK.x - SHEET.w / 2 + 0.17, SHEET_TOP + 0.01, rowZ(row)];

function rowZ(row: number): number {
  return -SHEET.d / 2 + 0.2 + row * ROW_PITCH;
}

function rowPoints(x0: number, y: number, rows: number, progress = 1): number[] {
  const rand = seeded(55);
  const out: number[] = [];
  for (let r = 0; r < rows; r++) {
    const z = rowZ(r);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const b = ((i + 1) / 8) * Math.PI * 2;
      out.push(x0 + 0.08 + Math.cos(a) * 0.035, y, z + Math.sin(a) * 0.035, x0 + 0.08 + Math.cos(b) * 0.035, y, z + Math.sin(b) * 0.035);
    }
    out.push(x0 + 0.115, y, z, x0 + 0.2, y, z, x0 + 0.17, y, z, x0 + 0.17, y, z + 0.03);
    const length = (0.3 + rand() * 0.35) * Math.min(Math.max(progress * ROWS - r, 0), 1);
    let x = x0 + 0.26;
    while (x < x0 + 0.26 + length - 0.01) {
      const w = Math.min(0.04 + rand() * 0.1, x0 + 0.26 + length - x);
      out.push(x, y, z, x + w, y, z);
      x += w + 0.03;
    }
  }
  return out;
}

function buildTray(kit: Kit): void {
  const { w, d, h, rim } = TRAY;
  kit.solid(
    merge([
      boxAt(w, h, d, 0, 0, 0),
      boxAt(w, rim, 0.05, 0, h, -d / 2 + 0.025),
      boxAt(w, rim, 0.05, 0, h, d / 2 - 0.025),
      boxAt(0.05, rim, d, -w / 2 + 0.025, h, 0),
      boxAt(0.05, rim, d, w / 2 - 0.025, h, 0),
    ]),
    { tone: 0.26 },
  );
  const sheets = Array.from({ length: STACK.sheets }, (_, k) => boxAt(SHEET.w, SHEET.t, SHEET.d, STACK.x + k * 0.012, TRAY.h + k * (SHEET.t + 0.006), -k * 0.01));
  kit.solid(merge(sheets), { tone: 0.78 });
  kit.lines(rowPoints(STACK.x - SHEET.w / 2 + 0.06, SHEET_TOP + 0.002, ROWS), { opacity: 0.75 });
  kit.lines(rectXZ(STAGE.x - SHEET.w / 2 - 0.02, -SHEET.d / 2 - 0.02, STAGE.x + SHEET.w / 2 + 0.02, SHEET.d / 2 + 0.02, TRAY.h + 0.003), { opacity: 0.55, dash: 0.05 });
}

function buildDrum(kit: Kit): Group {
  const drum = new Group();
  drum.position.set(DRUM.x, TRAY.h + DRUM.r + 0.02, DRUM.z);
  kit.group.add(drum);
  const body = kit.solid(cylinderAt(DRUM.r, DRUM.w, 0, -DRUM.w / 2, 0, 24).rotateZ(Math.PI / 2), { tone: 0.6 });
  drum.add(body);
  const notches: number[] = [];
  for (let i = 0; i < 12; i++) {
    const a = i * NOTCH;
    notches.push(DRUM.w / 2 + 0.003, Math.cos(a) * DRUM.r * 0.55, Math.sin(a) * DRUM.r * 0.55, DRUM.w / 2 + 0.003, Math.cos(a) * DRUM.r * 0.95, Math.sin(a) * DRUM.r * 0.95);
  }
  drum.add(kit.lines(notches, { opacity: 0.8 }));
  kit.solid(merge([boxAt(0.04, DRUM.r + 0.04, 0.12, DRUM.x - DRUM.w / 2 - 0.04, TRAY.h, DRUM.z), boxAt(0.04, DRUM.r + 0.04, 0.12, DRUM.x + DRUM.w / 2 + 0.04, TRAY.h, DRUM.z)]), { tone: 0.45 });
  return drum;
}

function buildTemp(kit: Kit): { sheet: Group; rows: ReturnType<typeof liveLines> } {
  const sheet = new Group();
  kit.group.add(sheet);
  sheet.add(kit.solid(boxAt(SHEET.w, SHEET.t, SHEET.d, 0, 0, 0), { tone: 0.9 }));
  const rows = liveLines(kit, 90, { opacity: 0.85 });
  sheet.add(rows.object);
  sheet.visible = false;
  return { sheet, rows };
}

interface Writer {
  phase: "idle" | "write" | "sync" | "rename" | "settle";
  t: number;
  queued: boolean;
}

function build(kit: Kit): CustomBuild {
  buildTray(kit);
  const drum = buildDrum(kit);
  const temp = buildTemp(kit);
  const rowLamps: Lamp[] = Array.from({ length: ROWS }, (_, r) => kit.indicator([STACK.x - SHEET.w / 2 - 0.05, SHEET_TOP + 0.01, rowZ(r)], { size: 0.045 }));
  const syncLamp = kit.indicator([STAGE.x + SHEET.w / 2 - 0.08, TRAY.h + 0.06, -SHEET.d / 2 + 0.08], { size: 0.06 });
  const fileLamp = kit.indicator([STACK.x, SHEET_TOP + 0.03, SHEET.d / 2 - 0.05], { size: 0.06 });
  kit.inside("profiles.json", [STACK.x, SHEET_TOP, SHEET.d / 2]);
  kit.inside(".profiles-*.tmp", [STAGE.x, TRAY.h + 0.05, SHEET.d / 2]);
  kit.inside("version", [DRUM.x, TRAY.h + DRUM.r * 2 + 0.05, DRUM.z]);
  const writer: Writer = { phase: "idle", t: 0, queued: false };
  profileControl.current = { highlight: (row) => rowLamps[row]?.pulse(1) };
  let reads = 0;
  let drumTarget = 0;

  kit.onArrive((flowId) => {
    if (flowId === "owner") rowLamps[Math.floor(Math.random() * ROWS)].pulse(0.9);
    if (flowId !== "profile") return;
    reads += 1;
    if (reads % 2 === 1) rowLamps[Math.floor(Math.random() * ROWS)].pulse(1);
    else if (writer.phase === "idle") writer.phase = "write";
    else writer.queued = true;
  });

  kit.animate((dt) => {
    drum.rotation.x += (drumTarget - drum.rotation.x) * (1 - Math.exp(-dt * 6));
    if (writer.phase === "idle") return;
    writer.t += dt;
    const done = writer.t >= PHASE[writer.phase];
    const s = smooth(writer.t / PHASE[writer.phase]);
    temp.sheet.visible = true;
    if (writer.phase === "write") {
      temp.sheet.position.set(STAGE.x, TRAY.h, 0);
      temp.rows.set(rowPoints(-SHEET.w / 2 + 0.06, SHEET.t + 0.002, ROWS, s));
    } else if (writer.phase === "sync") {
      if (writer.t - dt <= 0) syncLamp.pulse(1);
    } else if (writer.phase === "rename") {
      const lift = Math.sin(s * Math.PI) * 0.35;
      temp.sheet.position.set(STAGE.x + (STACK.x + 0.024 - STAGE.x) * s, TRAY.h + (SHEET_TOP - SHEET.t - TRAY.h) * s + lift, -0.02 * s);
    }
    if (!done) return;
    writer.t = 0;
    if (writer.phase === "write") writer.phase = "sync";
    else if (writer.phase === "sync") writer.phase = "rename";
    else if (writer.phase === "rename") {
      writer.phase = "settle";
      fileLamp.pulse(1);
      drumTarget += NOTCH;
    } else {
      temp.sheet.visible = false;
      writer.phase = writer.queued ? "write" : "idle";
      writer.queued = false;
    }
  });
  return { top: SHEET_TOP + 0.3 };
}

export const profilesShape: PieceShape = { kind: "custom", build };

export const PROFILES_FROM_SERVER: Vec3 = [STACK.x, 0.3, TRAY.d / 2 + 0.05];
export const PROFILES_FROM_HUB: Vec3 = [TRAY.w / 2 + 0.05, 0.3, -0.3];
