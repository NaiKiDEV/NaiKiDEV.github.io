import type { TopicId } from "../data/topics";
import type { Vec3 } from "../scene/types";
import type { LedgerRow, LegendRow, SystemDef } from "./kit/types";
import { wireKey } from "./kit/keys";
import { system as chat } from "./chat";
import { system as photoUploads } from "./photo-uploads";

export interface SystemPage {
  slug: string;
  title: string;
  summary: string;
  topics: readonly TopicId[];
  stageCount: number;
  scale: { min: number; max: number };
  ledger: readonly LedgerRow[];
  legend: readonly LegendRow[];
  stages: readonly { id: string; title: string; people: number; body: readonly string[]; before?: string; after: string }[];
  pieces: readonly { id: string; name: string; position: Vec3; footprint: readonly [number, number]; round: boolean; external: boolean }[];
  wires: readonly { from: string; to: string; bend?: Vec3; dashed: boolean }[];
  first: { pieces: readonly string[]; wires: readonly (readonly [string, string])[] };
}

function describe<Setup>(def: SystemDef<Setup>): SystemPage {
  const first = def.stages[0];
  const plan = def.drawing.plans.wide[def.drawing.plans.wide.length - 1];
  const at = (spot: readonly [number, number] | undefined): Vec3 => [spot?.[0] ?? 0, 0, spot?.[1] ?? 0];
  return {
    slug: def.slug,
    title: def.title,
    summary: def.summary,
    topics: def.topics,
    stageCount: def.stages.length,
    scale: def.scale,
    ledger: def.ledger,
    legend: def.drawing.legend,
    stages: def.stages.map((s) => ({ id: s.id, title: s.title, people: s.people, body: s.body, before: s.before?.label, after: s.after.label })),
    pieces: def.drawing.pieces.map((p) => ({ id: p.id, name: p.name, position: at(plan.at[p.id]), footprint: p.footprint, round: p.round ?? false, external: p.external ?? false })),
    wires: def.drawing.wires.map((w) => ({ from: w.from, to: w.to, bend: plan.via?.[wireKey(w.from, w.to)] ? at(plan.via[wireKey(w.from, w.to)]) : undefined, dashed: (w.dashed || w.broken) ?? false })),
    first: first ? def.model.layout(first.after.setup) : { pieces: [], wires: [] },
  };
}

export const SYSTEM_PAGES: readonly SystemPage[] = [describe(photoUploads), describe(chat)];
