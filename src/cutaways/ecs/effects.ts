import { ArchetypeStorage } from "./archetype.ts";
import { applyCommand, type Recorded } from "./commands.ts";
import type { Entity } from "./entity.ts";
import { SparseStorage } from "./sparse.ts";
import type { World } from "./world.ts";

export interface Place {
  readonly lane: number;
  readonly at: number;
}

export interface Shift {
  readonly entity: Entity;
  readonly from: Place | null;
  readonly to: Place | null;
  readonly filled: { readonly entity: Entity; readonly from: number } | null;
}

export interface Effect extends Recorded {
  readonly done: boolean;
  readonly shifts: readonly Shift[];
}

function rowShift(storage: ArchetypeStorage, entity: Entity, run: () => boolean): { done: boolean; shifts: Shift[] } {
  const before = storage.locate(entity);
  const last = before ? before.table.length - 1 : -1;
  const lastEntity = before ? (before.table.entities[last] ?? 0) : 0;
  const done = run();
  const after = storage.locate(entity);
  if (!done || (before && after && before.table === after.table)) return { done, shifts: [] };
  return {
    done,
    shifts: [
      {
        entity,
        from: before && { lane: before.table.id, at: before.row },
        to: after && { lane: after.table.id, at: after.row },
        filled: before && before.row !== last ? { entity: lastEntity, from: last } : null,
      },
    ],
  };
}

function entryShifts(storage: SparseStorage, entity: Entity, run: () => boolean): { done: boolean; shifts: Shift[] } {
  const before = storage.sets.map((s) => ({ at: s.position(entity), last: s.length - 1, lastEntity: s.dense[s.length - 1] ?? 0 }));
  const done = run();
  const shifts: Shift[] = [];
  if (done) {
    storage.sets.forEach((s, lane) => {
      const was = before[lane]!;
      const at = s.position(entity);
      if ((was.at < 0) === (at < 0)) return;
      if (at >= 0) shifts.push({ entity, from: null, to: { lane, at }, filled: null });
      else shifts.push({ entity, from: { lane, at: was.at }, to: null, filled: was.at !== was.last ? { entity: was.lastEntity, from: was.last } : null });
    });
  }
  return { done, shifts };
}

export function perform(world: World, recorded: Recorded): Effect {
  const { command } = recorded;
  const run = (): boolean => applyCommand(world, command);
  const { storage } = world;
  if (storage instanceof ArchetypeStorage) return { ...recorded, ...rowShift(storage, command.entity, run) };
  if (storage instanceof SparseStorage) return { ...recorded, ...entryShifts(storage, command.entity, run) };
  return { ...recorded, done: run(), shifts: [] };
}
