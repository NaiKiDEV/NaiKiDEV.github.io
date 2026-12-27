import { ArchetypeStorage } from "./archetype.ts";
import { generationOf, indexOf } from "./entity.ts";
import type { Paint } from "./paint.ts";
import { num } from "./pen.ts";
import { C } from "./scene.ts";
import { countKinds } from "./session.ts";

const SEEN: ReadonlySet<number> = new Set([C.Position.id, C.Velocity.id, C.Heading.id]);

export interface Lines {
  readonly id: string;
  readonly more: string;
}

export function linesOf(p: Paint, hint: string): Lines {
  const { kept } = p;
  if (kept === null) return { id: "", more: hint };
  const { world } = p.runner;
  const index = indexOf(kept);
  const name = p.narrow ? `Index ${index}, gen ${generationOf(kept)}` : `Selected index ${index}, generation ${generationOf(kept)}`;
  if (p.selected === null) {
    if (world.pending.has(kept)) return { id: `${name}: reserved`, more: hint || "No components yet" };
    return { id: `${name}: stale`, more: hint || (p.occupant !== null ? `Index ${index} now holds generation ${generationOf(p.occupant)}` : `Index ${index} is free`) };
  }
  const types = world.typesOf(kept);
  const at = world.storage instanceof ArchetypeStorage ? world.storage.locate(kept) : null;
  const where = at ? `row ${at.row} of ${at.table.length}` : `in ${types.length} ${types.length === 1 ? "set" : "sets"}`;
  const listed = types.filter((t) => !p.narrow || !SEEN.has(t.id));
  return { id: `${name}, ${where}`, more: hint || listed.map((t) => (t.tag ? t.name : `${t.name} ${t.fields.map((f) => num(world.get(kept, t, f))).join(" ")}`)).join("  ") };
}

export function stepText(p: Paint): string {
  const { cursor, last } = p.runner;
  if (p.fast || cursor === 0 || !last) return "";
  return last.kind === "system" ? last.system.name : "Sync point";
}

export function sceneText(p: Paint, line: string): string {
  const { runner, shown } = p;
  const n = countKinds(runner);
  const system = shown ? ` ${shown.system.name} ${shown.running ? "running" : "shown"}.` : "";
  return `Frame ${runner.frame}. ${n.units} units, ${n.burning} burning units, ${n.hot} hot sparks, ${n.cooled} cooled sparks, ${n.emitters} emitters in ${runner.world.kind === "archetype" ? "archetype tables" : "sparse sets"}.${system} ${line}`;
}

export function hintOf(p: Paint, entity: number | null): string {
  if (entity === null) return "";
  return `Index ${indexOf(entity)}, generation ${generationOf(entity)}: ${p.runner.world.typesOf(entity).map((t) => t.name).join(", ")}`;
}
