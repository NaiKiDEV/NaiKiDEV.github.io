import { WORKGROUP } from "./scene.ts";
import { EVENT } from "./events.ts";
import { Tracer, launch } from "./walk.ts";

export interface Cost {
  readonly boxes: number;
  readonly tests: number;
  readonly calls: number;
  readonly reach: number;
}

export interface Survey {
  readonly across: number;
  readonly down: number;
  readonly mean: Float32Array;
  readonly peak: number;
  cost(x: number, y: number): Cost;
}

export const workOf = (c: Cost): number => c.boxes + c.tests + c.calls;

export function unpack(word: number, reach: number): Cost {
  return { boxes: word & 0x7ff, tests: (word >>> 11) & 0x7ff, calls: word >>> 22, reach };
}

function summary(size: readonly [number, number], every: number, cost: (x: number, y: number) => Cost): Survey {
  const across = Math.ceil(size[0] / WORKGROUP);
  const down = Math.ceil(size[1] / WORKGROUP);
  const mean = new Float32Array(across * down);
  let peak = 0;
  for (let g = 0; g < mean.length; g++) {
    const x0 = (g % across) * WORKGROUP;
    const y0 = Math.floor(g / across) * WORKGROUP;
    let sum = 0;
    let n = 0;
    for (let y = every >> 1; y < WORKGROUP; y += every) {
      for (let x = every >> 1; x < WORKGROUP; x += every) {
        sum += workOf(cost(Math.min(size[0] - 1, x0 + x), Math.min(size[1] - 1, y0 + y)));
        n++;
      }
    }
    mean[g] = sum / n;
    peak = Math.max(peak, mean[g]!);
  }
  return { across, down, mean, peak, cost };
}

export function surveyOf(raw: ArrayBuffer, size: readonly [number, number]): Survey {
  const u = new Uint32Array(raw);
  const f = new Float32Array(raw);
  return summary(size, 1, (x, y) => {
    const at = (y * size[0] + x) * 2;
    return unpack(u[at]!, f[at + 1]!);
  });
}

export function costOf(tracer: Tracer, x: number, y: number, size: readonly [number, number], time: number): Cost {
  const held = tracer.log;
  const log: NonNullable<Tracer["log"]> = [];
  tracer.log = log;
  launch(tracer, x, y, size, time);
  tracer.log = held;
  const count = (kind: number): number => log.reduce((n, e) => n + Number(e.kind === kind), 0);
  const end = log.find((e) => e.kind === EVENT.end);
  return { boxes: count(EVENT.box), tests: count(EVENT.triangle), calls: count(EVENT.call), reach: end?.a === 1 ? end.v[0] : -1 };
}

export function surveyFrom(tracer: Tracer, size: readonly [number, number], time: number): Survey {
  return summary(size, WORKGROUP, (x, y) => costOf(tracer, x, y, size, time));
}
