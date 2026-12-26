import type { RequestId, Step } from "./session.ts";
import type { KeyId, PlacementId } from "./store.ts";

export interface ShardingPreset {
  readonly key: KeyId;
  readonly placement: PlacementId;
  readonly shards?: number;
  readonly steps?: readonly Step[];
  readonly request?: RequestId;
}
