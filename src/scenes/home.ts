import type { FlowSpec, PieceSpec, SceneSpec, Vec3 } from "../scene/types";
import { CARD_LABEL, cardShape, STACK_LABEL, stackShape } from "./home/desk";
import { layoutModel, modelFlows, modelShape } from "./home/model";
import { exhibitFlows, exhibits } from "./home/exhibits";
import { sealed } from "./home/sealed";
import type { Destination, HubData } from "./home/types";

const GAP_X = 6.4;
const GAP_Z = 5.6;
const PER_ROW = 3;
const PORTRAIT_PER_ROW = 2;
const STAGGER = 0.22;
const FOOTPRINT = { w: 5.4, d: 4.4 };
const TARGET_SIZE = 12;
const POOL = 1.75;
const POWER = 6;
const TINT = 0.25;

export interface HomeScene {
  spec: SceneSpec;
  scale: number;
}

function piece(d: Destination, position: Vec3, data: HubData): PieceSpec | null {
  switch (d.kind) {
    case "library":
      return { id: d.id, position, shape: stackShape(data.entries), labelAt: STACK_LABEL, tint: TINT };
    case "contact":
      return { id: d.id, position, shape: cardShape, labelAt: CARD_LABEL, tint: TINT };
    case "private":
      return { id: d.id, position, ...sealed[d.model ?? "case"] };
    case "project": {
      const exhibit = exhibits[d.id];
      if (exhibit) {
        const { shape, scale, labelAt } = exhibit;
        return { id: d.id, position, shape, scale, labelAt, tint: TINT };
      }
      return d.diagram ? { id: d.id, position, shape: modelShape(d.diagram), labelAt: layoutModel(d.diagram).label, tint: TINT } : null;
    }
  }
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));
}

function rowsFor(destinations: readonly Destination[], perRow: number): Destination[][] {
  const featured = destinations.filter((d) => d.kind === "project" && d.featured);
  const rest = destinations.filter((d) => (d.kind === "project" && !d.featured) || d.kind === "private");
  const desk = destinations.filter((d) => d.kind === "library" || d.kind === "contact");
  if (featured.length % perRow !== 0) return chunk([...featured, ...rest, ...desk], perRow);
  return [...chunk(featured, perRow), ...chunk([...rest, ...desk], perRow)];
}

export function buildHomeScene(data: HubData, portrait: boolean): HomeScene {
  const perRow = portrait ? PORTRAIT_PER_ROW : PER_ROW;
  const rows = rowsFor(data.destinations, perRow);
  const pieces: PieceSpec[] = [];
  const flows: FlowSpec[] = [];
  const depth = (rows.length - 1) * GAP_Z;
  rows.forEach((row, r) => {
    const z = depth / 2 - r * GAP_Z;
    const shift = (r % 2 === 0 ? -STAGGER : STAGGER) * GAP_X;
    row.forEach((d, i) => {
      const x = (i - (perRow - 1) / 2) * GAP_X + shift;
      const position: Vec3 = [x, 0, z];
      const made = piece(d, position, data);
      if (!made) return;
      pieces.push(made);
      const exhibit = d.kind === "project" ? exhibits[d.id] : undefined;
      if (exhibit) flows.push(...exhibitFlows(d.id, exhibit, position));
      else if (d.diagram) flows.push(...modelFlows(d.diagram, position));
    });
  });

  const spanX = (perRow - 1 + STAGGER * 2) * GAP_X + FOOTPRINT.w;
  const spanZ = depth + FOOTPRINT.d;
  const scale = TARGET_SIZE / Math.max(spanX, spanZ);
  const reach = Math.max(spanX, spanZ) * scale;
  const radius = reach / 2;
  const swing = portrait ? 0 : reach * 0.3;
  const lampHeight = radius * 2.8;
  return {
    scale,
    spec: {
      slug: "home",
      overview: { position: [swing, reach * 1.25, reach * (portrait ? 0.95 : 1.3)], target: [0, 0, 0] },
      chambers: [],
      pieces,
      flows,
      chapters: [],
      lamp: { position: [-radius * 0.25, lampHeight, radius * 0.4], target: [0, 0, 0], angle: Math.atan((radius * POOL) / lampHeight), power: POWER },
    },
  };
}
