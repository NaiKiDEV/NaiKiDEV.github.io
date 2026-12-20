import type { Pick } from "./scene.ts";
import type { StorageKind } from "./storage.ts";

export type StorageView = "access" | "changed";

export type Panel = "storage" | "schedule";

export interface EcsPreset {
  readonly frame: number;
  readonly step?: number;
  readonly play?: boolean;
  readonly storage?: StorageKind;
  readonly systems?: readonly string[];
  readonly sees?: Readonly<Record<string, readonly string[]>>;
  readonly select?: Pick | null;
  readonly pickAt?: number;
  readonly focus?: string | null;
  readonly view?: StorageView;
  readonly panel?: Panel;
  readonly seed?: number;
}
