import { useSyncExternalStore } from "react";
import type { Sealed } from "../kernel/store";

export function useStore<S, T>(store: Sealed<S>, pick: (state: S) => T): T {
  return useSyncExternalStore(store.subscribe, () => pick(store.state));
}
