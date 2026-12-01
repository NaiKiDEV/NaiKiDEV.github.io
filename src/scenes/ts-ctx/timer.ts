import { Group } from "three";
import type { CustomBuild, Kit, PieceShape } from "../../scene/types";
import { boxAt, circleXZ, cylinderAt, dialPoint, merge } from "./draw";
import { ASKED_SECONDS, BUDGET_SECONDS, DEADLINE_RATE, DIAL_SECONDS, UNIT_TOP } from "./layout";
import { clock } from "./state";
import { housing, knifeSwitch, SWITCH_INSIDE, type Lamp, type Switch } from "./unit";

const SWITCH_AT = { x: -0.45, z: -0.05 };
const DIAL = { x: 0.53, z: 0.0, r: 0.42 };
const DRUM = 0.16;
const FACE_Y = UNIT_TOP + DRUM + 0.055;
const RESET_AFTER = 1.1;
const HAND_RETURN = 7;

function dialFace(kit: Kit): void {
  kit.solid(cylinderAt(DIAL.r + 0.07, DRUM, DIAL.x, UNIT_TOP, DIAL.z, 48), { tone: 0.42 });
  kit.solid(cylinderAt(DIAL.r + 0.03, 0.05, DIAL.x, UNIT_TOP + DRUM, DIAL.z, 48), { tone: 0.76 });
  const ticks: number[] = [];
  for (let s = 0; s < DIAL_SECONDS; s++) {
    const [ix, , iz] = dialPoint(s, DIAL.r * (s % 3 === 0 ? 0.68 : 0.8), FACE_Y);
    const [ox, , oz] = dialPoint(s, DIAL.r * 0.92, FACE_Y);
    ticks.push(DIAL.x + ix, FACE_Y, DIAL.z + iz, DIAL.x + ox, FACE_Y, DIAL.z + oz);
  }
  kit.lines([...circleXZ(DIAL.x, FACE_Y, DIAL.z, DIAL.r * 0.96, 48), ...ticks], { opacity: 0.75 });
}

function stopPin(kit: Kit, seconds: number): void {
  const [px, , pz] = dialPoint(seconds, DIAL.r * 0.84, 0);
  kit.solid(cylinderAt(0.032, 0.1, DIAL.x + px, FACE_Y - 0.005, DIAL.z + pz, 16), { tone: 0.16 });
}

function askedMark(kit: Kit): void {
  const [ix, , iz] = dialPoint(ASKED_SECONDS, DIAL.r * 0.28, FACE_Y + 0.004);
  const [ox, , oz] = dialPoint(ASKED_SECONDS, DIAL.r * 0.98, FACE_Y + 0.004);
  kit.lines([DIAL.x + ix, FACE_Y + 0.004, DIAL.z + iz, DIAL.x + ox, FACE_Y + 0.004, DIAL.z + oz], { opacity: 0.8, dash: 0.05 });
  const [cx, , cz] = dialPoint(ASKED_SECONDS, DIAL.r * 0.84, 0);
  kit.lines(circleXZ(DIAL.x + cx, FACE_Y + 0.004, DIAL.z + cz, 0.045, 16), { opacity: 0.8, dash: 0.03 });
}

function hand(kit: Kit): Group {
  const pivot = new Group();
  pivot.position.set(DIAL.x, FACE_Y, DIAL.z);
  kit.group.add(pivot);
  pivot.add(kit.solid(merge([boxAt(0.026, 0.018, DIAL.r * 0.86, 0, 0, -DIAL.r * 0.36), cylinderAt(0.05, 0.03, 0, 0, 0, 20)]), { tone: 0.9, edgeAngle: 40 }));
  return pivot;
}

const handAngle = (phase: number): number => phase * (BUDGET_SECONDS / DIAL_SECONDS) * Math.PI * 2;

function rearming(kit: Kit, unit: Switch): (time: number) => void {
  let trippedAt = -1;
  kit.animate((_, time) => {
    if (trippedAt >= 0 && time - trippedAt > RESET_AFTER) {
      trippedAt = -1;
      unit.close();
    }
  });
  return (time) => {
    trippedAt = time;
    unit.open();
  };
}

function followHand(kit: Kit, pivot: Group, phase: () => number): void {
  let shown = 0;
  kit.animate((dt) => {
    const target = handAngle(phase());
    const k = target < shown ? 1 - Math.exp(-dt * HAND_RETURN) : 1;
    shown += (target - shown) * k;
    pivot.rotation.y = -shown;
  });
}

interface Timer {
  lamp: Lamp;
  trip: (time: number) => void;
  hand: Group;
}

function timerUnit(kit: Kit): Timer {
  const lamp = housing(kit);
  const unit = knifeSwitch(kit, SWITCH_AT.x, SWITCH_AT.z);
  dialFace(kit);
  stopPin(kit, BUDGET_SECONDS);
  const trip = rearming(kit, unit);
  return { lamp, trip, hand: hand(kit) };
}

function buildBudget(kit: Kit): CustomBuild {
  const timer = timerUnit(kit);
  let now = 0;
  kit.animate((dt, time) => {
    now = time;
    clock.phase = Math.min(clock.phase + dt * DEADLINE_RATE, 1);
  });
  followHand(kit, timer.hand, () => clock.phase);
  kit.onDepart((flowId) => {
    if (flowId !== "deadline") return;
    clock.phase = 0;
    timer.trip(now);
    timer.lamp.pulse(1);
  });
  kit.inside("AbortController", SWITCH_INSIDE(SWITCH_AT.x, SWITCH_AT.z));
  kit.inside("timer, 8 s", [DIAL.x, UNIT_TOP + 0.3, DIAL.z]);
  kit.inside("parent listener", [0, 0.6, -1.15]);
  return { top: UNIT_TOP + 0.3 };
}

function buildStep(kit: Kit): CustomBuild {
  const timer = timerUnit(kit);
  askedMark(kit);
  let now = 0;
  kit.animate((_, time) => {
    now = time;
  });
  followHand(kit, timer.hand, () => clock.phase);
  kit.onArrive((flowId) => {
    if (flowId !== "deadline") return;
    timer.trip(now);
    timer.lamp.pulse(1);
  });
  kit.inside("AbortController", SWITCH_INSIDE(SWITCH_AT.x, SWITCH_AT.z));
  kit.inside("parent's deadline", [DIAL.x, UNIT_TOP + 0.3, DIAL.z]);
  kit.inside("parent listener", [0, 0.6, -1.15]);
  return { top: UNIT_TOP + 0.3 };
}

export const budgetShape: PieceShape = { kind: "custom", build: buildBudget };

export const stepShape: PieceShape = { kind: "custom", build: buildStep };
