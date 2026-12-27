import { compare, owned, type Comparison, type Row, type Stack } from "./compare.ts";
import { graphOf, join, type Graph } from "./graph.ts";
import type { Inspection, World } from "./model.ts";

export interface Band {
  readonly name: string;
  readonly serial: number;
  readonly rows: number;
}

export interface Scene {
  readonly rows: readonly Row[];
  readonly graph: Graph;
  readonly bands: readonly Band[];
  readonly main: Comparison;
}

export interface SceneInput {
  readonly main: Stack;
  readonly beside: Stack | null;
  readonly world: World;
  readonly last: Inspection | null;
}

export function sceneOf(input: SceneInput): Scene {
  const { main, beside, world } = input;
  const own = compare(main, world, 0, owned(beside?.state ?? null), input.last);
  if (!beside) {
    return { rows: own.rows, graph: graphOf(own.rows, own.plan, 0), bands: [{ name: main.name, serial: main.state.serial, rows: own.rows.length }], main: own };
  }
  const other = compare(beside, world, 1, owned(main.state), null);
  return {
    rows: [...other.rows, ...own.rows],
    graph: join([graphOf(other.rows, other.plan, 1), graphOf(own.rows, own.plan, 0)]),
    bands: [
      { name: beside.name, serial: beside.state.serial, rows: other.rows.length },
      { name: main.name, serial: main.state.serial, rows: own.rows.length },
    ],
    main: own,
  };
}
