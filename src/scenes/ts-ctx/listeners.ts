import type { Beat, BeatContext } from "../../scene/types";
import { boxAt, hookGeometry, merge, smooth } from "./draw";
import { AT, SIGNAL_Y, UNIT } from "./layout";
import { prop, type Prop } from "./props";
import { clock } from "./state";

const SLOTS = 4;
const PITCH = 0.17;
const HOOK_SCALE = 2;
const SPAWN_EVERY = 0.85;
const DROP = 0.3;
const CANCEL_AFTER = 0.9;
const LEAVE = 0.45;
const FALL = 0.6;

type HookState = "idle" | "live" | "leaving" | "falling";

interface Hook {
  prop: Prop;
  slot: number;
  state: HookState;
  forgotten: boolean;
  age: number;
}

const rod = {
  x: AT.timeout[0],
  y: AT.timeout[1] + SIGNAL_Y,
  z: AT.timeout[2] + UNIT.d / 2 + 0.09,
};

function hookShape(): ReturnType<typeof merge> {
  return merge([hookGeometry(0.075, 0.017), boxAt(0.014, 0.2, 0.014, 0, -0.27, 0), boxAt(0.12, 0.11, 0.09, 0, -0.42, 0)]);
}

function place(hook: Hook): void {
  const z = rod.z + hook.slot * PITCH;
  const m = hook.prop.mesh;
  if (hook.state === "live") {
    const drop = smooth(hook.age / DROP);
    m.position.set(rod.x, rod.y + (1 - drop) * 0.4, z);
    hook.prop.fade(drop);
    hook.prop.glow(hook.forgotten ? smooth((hook.age - CANCEL_AFTER) / 0.4) : 0);
  } else if (hook.state === "leaving") {
    const out = smooth(hook.age / LEAVE);
    m.position.set(rod.x, rod.y + out * 0.45, z);
    hook.prop.fade(1 - out);
  } else if (hook.state === "falling") {
    const out = smooth(hook.age / FALL);
    m.position.set(rod.x, rod.y - out * 0.6, z);
    m.rotation.z = out * 0.6;
    hook.prop.fade(1 - out);
  }
}

function step(hook: Hook, dt: number): void {
  hook.age += dt;
  if (hook.state === "live" && !hook.forgotten && hook.age > CANCEL_AFTER) {
    hook.state = "leaving";
    hook.age = 0;
  }
  const done = (hook.state === "leaving" && hook.age > LEAVE) || (hook.state === "falling" && hook.age > FALL);
  if (done) {
    hook.state = "idle";
    hook.prop.fade(0);
    return;
  }
  if (hook.state !== "idle") place(hook);
}

export function listenersBeat(ctx: BeatContext): Beat {
  ctx.setFlowRate("fetch", 1.6);
  ctx.setFlowRate("manual", 2.4);
  const hooks: Hook[] = Array.from({ length: SLOTS }, (_, slot) => {
    const made = prop(hookShape(), 0.86);
    made.mesh.scale.setScalar(HOOK_SCALE);
    made.fade(0);
    ctx.add(made.mesh);
    return { prop: made, slot, state: "idle" as HookState, forgotten: false, age: 0 };
  });
  let spawnIn = 0.2;
  let born = 0;
  let lastPhase = clock.phase;
  const spawn = (): void => {
    const free = hooks.find((h) => h.state === "idle");
    if (!free) return;
    free.state = "live";
    free.age = 0;
    free.forgotten = born % 2 === 1;
    free.prop.mesh.rotation.z = 0;
    born++;
  };
  return {
    update(dt) {
      if (clock.phase < lastPhase - 0.5) {
        for (const h of hooks) {
          if (h.state === "idle") continue;
          h.state = "falling";
          h.age = 0;
        }
      }
      lastPhase = clock.phase;
      spawnIn -= dt;
      if (spawnIn <= 0) {
        spawnIn = SPAWN_EVERY;
        spawn();
      }
      for (const h of hooks) step(h, dt);
    },
    dispose() {},
  };
}
