import type { Vec3 } from "../../scene/types";
import { LISTENER_IN, SIGNAL_IN } from "./consumers";
import { between, world } from "./layout";
import { ROOT_OUT } from "./root";
import { INLET, OUTLET } from "./unit";
import { VALUE_IN, VALUE_LEFT, VALUE_LOOKUP, VALUE_RIGHT } from "./value";

const arc = (a: Vec3, b: Vec3, lift: number): Vec3[] => [a, between(a, b, 0.5, lift), b];

const branch = (a: Vec3, b: Vec3): Vec3[] => [a, [a[0] + Math.sign(b[0] - a[0]) * 0.5, a[1], a[2]], [b[0], b[1] + 0.3, b[2] - 0.5], b];

const drop = (a: Vec3, b: Vec3): Vec3[] => [a, [a[0], a[1], a[2] + 0.7], [b[0], b[1] + 0.35, b[2] - 0.7], b];

const rootOut = world("bg", ROOT_OUT);
const valueIn = world("value", VALUE_IN);
const valueRight = world("value", VALUE_RIGHT);
const valueLeft = world("value", VALUE_LEFT);
const timeoutIn = world("timeout", INLET);
const timeoutOut = world("timeout", OUTLET);
const cancelIn = world("cancel", INLET);
const cancelOut = world("cancel", OUTLET);
const stepIn = world("step", INLET);
const stepOut = world("step", OUTLET);
const apisSignal = world("apis", SIGNAL_IN);
const apisListener = world("apis", LISTENER_IN);
const stepSide = world("step", [0.95, 0.8, -0.2]);
const valueTop = world("value", VALUE_LOOKUP);

export const FLOW_PATHS = {
  derive: arc(rootOut, valueIn, 0.3),
  deriveTimeout: branch(valueRight, timeoutIn),
  deriveCancel: branch(valueLeft, cancelIn),
  deadline: arc(timeoutOut, stepIn, 0.3),
  fetch: drop(stepOut, apisSignal),
  manual: drop(cancelOut, apisListener),
  lookup: [stepSide, between(stepSide, valueTop, 0.3, 1.2), between(stepSide, valueTop, 0.75, 1.0), valueTop],
} satisfies Record<string, Vec3[]>;
