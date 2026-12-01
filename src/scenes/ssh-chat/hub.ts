import { Group, TorusGeometry, type Mesh } from "three";
import { ring } from "../../scene/kit";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { boxAt, cylinderAt, merge, rectXZ, smooth, type Lamp } from "./draw";
import { chat, hubControl } from "./state";

const PLATFORM = { r: 1.9, h: 0.16 };
const LOCK = { y: 1.25, w: 0.42, h: 0.34, d: 0.18 };
const ROOMS: readonly { at: Vec3; listed: boolean }[] = [
  { at: [-0.85, 0, 0.45], listed: true },
  { at: [0.8, 0, 0.7], listed: false },
];
const PLATE = { w: 0.62, h: 0.05, d: 0.44, pitch: 0.088, base: PLATFORM.h + 0.09 };
const HISTORY = 8;
const UNLISTED_SHARE = 0.35;
const POOL = HISTORY + 3;
const NAMES = { x: 0.15, z: -1.05, count: 6, pitch: 0.2 };

interface Plate {
  mesh: Mesh;
  y: number;
  level: number;
  enter: number;
  leave: number;
  active: boolean;
}

interface Room {
  holder: Group;
  plates: Plate[];
  stack: Plate[];
  scale: number;
  open: boolean;
  lamp: Lamp;
  listed: boolean;
}

function buildBase(kit: Kit): void {
  kit.solid(cylinderAt(PLATFORM.r, PLATFORM.h, 0, 0, 0, 64), { tone: 0.27 });
  kit.lines([...ring(PLATFORM.r * 0.9, PLATFORM.h + 0.003, 72), ...ring(0.32, PLATFORM.h + 0.003, 32)], { opacity: 0.45 });
  const shackle = new TorusGeometry(0.11, 0.03, 6, 16, Math.PI).translate(0, LOCK.y + LOCK.h, 0);
  kit.solid(merge([cylinderAt(0.08, LOCK.y - PLATFORM.h, 0, PLATFORM.h, 0, 20), boxAt(LOCK.w, LOCK.h, LOCK.d, 0, LOCK.y, 0), shackle]), { tone: 0.62 });
  kit.lines([0, LOCK.y + 0.1, LOCK.d / 2 + 0.003, 0, LOCK.y + 0.17, LOCK.d / 2 + 0.003], { opacity: 0.9 });
  const tags = Array.from({ length: NAMES.count }, (_, i) => boxAt(0.13, 0.24 + (i % 3) * 0.04, 0.03, NAMES.x + (i - (NAMES.count - 1) / 2) * NAMES.pitch, PLATFORM.h + 0.08, NAMES.z));
  kit.solid(merge([boxAt(NAMES.count * NAMES.pitch + 0.1, 0.08, 0.18, NAMES.x, PLATFORM.h, NAMES.z), ...tags]), { tone: 0.58 });
}

function buildRoom(kit: Kit, spec: (typeof ROOMS)[number]): Room {
  const holder = new Group();
  holder.position.set(...spec.at);
  kit.group.add(holder);
  const collar = kit.solid(cylinderAt(0.38, 0.09, 0, PLATFORM.h, 0, 36), { tone: spec.listed ? 0.6 : 0.42 });
  holder.add(collar);
  const spineTop = PLATE.base + HISTORY * PLATE.pitch + 0.04;
  holder.add(kit.solid(cylinderAt(0.022, spineTop - PLATFORM.h, 0, PLATFORM.h, -PLATE.d / 2 - 0.05, 10), { tone: 0.55 }));
  holder.add(kit.lines(rectXZ(-PLATE.w / 2 - 0.03, -PLATE.d / 2 - 0.03, PLATE.w / 2 + 0.03, PLATE.d / 2 + 0.03, spineTop), { opacity: 0.55, dash: spec.listed ? 0 : 0.05 }));
  const plates = Array.from({ length: POOL }, () => {
    const mesh = kit.solid(boxAt(PLATE.w, PLATE.h, PLATE.d, 0, 0, 0), { tone: 0.8 });
    holder.add(mesh);
    mesh.visible = false;
    return { mesh, y: 0, level: 0, enter: 1, leave: 0, active: false };
  });
  const world: Vec3 = [spec.at[0], spineTop + 0.08, spec.at[2]];
  const lamp = kit.indicator(world, { size: 0.06 });
  const room: Room = { holder, plates, stack: [], scale: 1, open: true, lamp, listed: spec.listed };
  for (let i = 0; i < (spec.listed ? 6 : 3); i++) push(room, true);
  return room;
}

function push(room: Room, instant = false): void {
  const plate = room.plates.find((p) => !p.active);
  if (!plate) return;
  plate.active = true;
  plate.leave = 0;
  plate.enter = instant ? 1 : 0;
  plate.level = room.stack.length;
  plate.y = PLATE.base + plate.level * PLATE.pitch + (instant ? 0 : 0.45);
  room.stack.push(plate);
  while (room.stack.length > HISTORY) evict(room);
  room.stack.forEach((p, i) => (p.level = i));
}

function evict(room: Room): void {
  const oldest = room.stack.shift();
  if (oldest) oldest.leave = 0.001;
}

function clear(room: Room): void {
  while (room.stack.length > 0) evict(room);
}

function animateRoom(room: Room, dt: number): void {
  room.scale += ((room.open ? 1 : 0) - room.scale) * (1 - Math.exp(-dt * 5));
  room.holder.scale.set(1, Math.max(room.scale, 0.001), 1);
  room.holder.visible = room.scale > 0.01;
  const k = 1 - Math.exp(-dt * 8);
  for (const p of room.plates) {
    if (!p.active) continue;
    p.enter = Math.min(p.enter + dt * 3, 1);
    if (p.leave > 0) {
      p.leave = Math.min(p.leave + dt * 1.6, 1);
      const t = smooth(p.leave);
      p.mesh.position.set(0, p.y - t * 0.12, PLATE.d * 0.2 + t * 0.9);
      p.mesh.scale.setScalar(Math.max(1 - t, 0.001));
      if (p.leave >= 1) {
        p.active = false;
        p.mesh.visible = false;
      }
      continue;
    }
    p.y += (PLATE.base + p.level * PLATE.pitch - p.y) * k;
    p.mesh.visible = true;
    p.mesh.position.set(0, p.y, 0);
    p.mesh.scale.setScalar(0.6 + 0.4 * smooth(p.enter));
  }
}

function build(kit: Kit): CustomBuild {
  buildBase(kit);
  const rooms = ROOMS.map((spec) => buildRoom(kit, spec));
  const lockLamp = kit.indicator([0, LOCK.y + LOCK.h / 2, LOCK.d / 2 + 0.01], { size: 0.07 });
  const nameLamp = kit.indicator([NAMES.x - 0.5, PLATFORM.h + 0.42, NAMES.z], { size: 0.05 });
  kit.inside("one lock", [0, LOCK.y + LOCK.h, 0]);
  kit.inside("public", [ROOMS[0].at[0], PLATE.base + 0.2, ROOMS[0].at[2] + PLATE.d / 2]);
  kit.inside("unlisted room", [ROOMS[1].at[0], PLATE.base + 0.2, ROOMS[1].at[2] + PLATE.d / 2]);
  kit.inside("names", [NAMES.x, PLATFORM.h + 0.35, NAMES.z]);

  hubControl.current = {
    dropRoom(index) {
      const room = rooms[index];
      if (!room || room.listed) return;
      clear(room);
      room.open = false;
    },
    restoreRoom(index) {
      const room = rooms[index];
      if (room) room.open = true;
    },
    wipe() {
      for (const room of rooms) clear(room);
      lockLamp.pulse(1);
    },
  };

  kit.onArrive((flowId) => {
    if (flowId !== "send") return;
    chat.posted += 1;
    lockLamp.pulse(0.9);
    const room = rooms[1].open && Math.random() < UNLISTED_SHARE ? rooms[1] : rooms[0];
    push(room);
    room.lamp.pulse(0.8);
  });
  kit.onDepart((flowId) => {
    if (flowId === "owner") nameLamp.pulse(1);
    if (flowId === "nudge") lockLamp.pulse(0.5);
  });
  kit.animate((dt) => {
    for (const room of rooms) animateRoom(room, dt);
  });
  return { top: LOCK.y + LOCK.h + 0.14 };
}

export const hubShape: PieceShape = { kind: "custom", build };

export const HUB_IN: Vec3 = [1.2, 0.4, 1.4];
export const HUB_NUDGE: Vec3 = [1.5, 1.0, 0.9];
export const HUB_NAMES: Vec3 = [NAMES.x - NAMES.count * NAMES.pitch / 2 - 0.1, PLATFORM.h + 0.3, NAMES.z];
