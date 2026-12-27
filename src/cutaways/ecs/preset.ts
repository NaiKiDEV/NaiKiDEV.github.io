import type { Pick, RecordedPick } from "./scene.ts";
import type { StorageKind } from "./storage.ts";
import type { Mode } from "./timeline.ts";

export type Show = "systems" | "sets" | "tables" | "ids" | "schedule" | "query" | "commands" | "changes" | "storage" | "access" | "world";

export interface EcsPreset {
  readonly frame: number;
  readonly step?: number;
  readonly back?: number;
  readonly live?: boolean;
  readonly play?: boolean;
  readonly slow?: boolean;
  readonly storage?: StorageKind;
  readonly systems?: readonly string[];
  readonly sees?: Readonly<Record<string, readonly string[]>>;
  readonly select?: Pick | RecordedPick | null;
  readonly pickAt?: number;
  readonly despawn?: boolean;
  readonly focus?: string | null;
  readonly show?: Show;
  readonly cores?: number;
  readonly mode?: Mode;
  readonly seed?: number;
}
