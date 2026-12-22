import { MathUtils, Vector3, type Box3, type SpotLight } from "three";
import { LAMP_POWER } from "./world";

const CLOSE = { direction: new Vector3(-3.6, 9, 3.2).normalize(), angle: 0.52, base: 7.2, perRadius: 1.9 } as const;
const HANDOVER = { direction: new Vector3(-3, 13.8, 5.3).normalize(), angle: 0.4, power: LAMP_POWER, perRadius: 8.8, near: 9, far: 42 } as const;
const STIFFNESS = 6.5;
const LINGER = 0.22;

export interface Subject {
  at: Vector3;
  radius: number;
}

export interface Lamp {
  update(dt: number, subject: Subject | null, strength?: number): void;
  handOver(dt: number, subject: Subject): void;
  snap(subject: Subject): void;
}

export function subjectOf(box: Box3): Subject | null {
  if (box.isEmpty()) return null;
  const at = box.getCenter(new Vector3());
  const radius = Math.hypot(box.max.x - box.min.x, box.max.z - box.min.z) / 2;
  return { at: at.setY(Math.max(box.min.y, 0)), radius };
}

export function createLamp(light: SpotLight, closePower: number, steady: boolean): Lamp {
  const rest = [...light.position, ...light.target.position, light.angle, light.intensity];
  const now = [...rest];
  const speed = rest.map(() => 0);
  const at = new Vector3();
  let goal = rest;
  let idle = LINGER;

  function closeOn({ at: aim, radius }: Subject, strength: number): number[] {
    at.copy(aim).addScaledVector(CLOSE.direction, CLOSE.base + CLOSE.perRadius * radius);
    return [...at, ...aim, CLOSE.angle, closePower].map((value, i) => MathUtils.lerp(rest[i], value, strength));
  }

  function handOverTo({ at: aim, radius }: Subject): number[] {
    at.copy(aim).addScaledVector(HANDOVER.direction, MathUtils.clamp(HANDOVER.perRadius * radius, HANDOVER.near, HANDOVER.far));
    return [...at, ...aim, HANDOVER.angle, HANDOVER.power];
  }

  function show(): void {
    light.position.set(now[0], now[1], now[2]);
    light.target.position.set(now[3], now[4], now[5]);
    light.angle = now[6];
    light.intensity = now[7];
  }

  function ease(dt: number): void {
    goal.forEach((to, i) => {
      speed[i] += ((to - now[i]) * STIFFNESS - 2 * speed[i]) * STIFFNESS * dt;
      now[i] += speed[i] * dt;
    });
    show();
  }

  return {
    update(dt, subject, strength = 1) {
      idle = subject ? 0 : idle + dt;
      if (steady) goal = rest;
      else if (subject) goal = closeOn(subject, strength);
      else if (idle >= LINGER) goal = rest;
      ease(dt);
    },
    handOver(dt, subject) {
      goal = handOverTo(subject);
      ease(dt);
    },
    snap(subject) {
      goal = handOverTo(subject);
      goal.forEach((value, i) => {
        now[i] = value;
        speed[i] = 0;
      });
      show();
    },
  };
}
