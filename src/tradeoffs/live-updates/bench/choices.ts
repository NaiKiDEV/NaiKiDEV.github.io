import type { Choice } from "../../kit/Conditions.tsx";
import type { Network, Path, Rate, Tab } from "../model/plan.ts";

export const RATES: readonly Choice<Rate>[] = [
  { id: "quiet", label: "every 20 s" },
  { id: "steady", label: "every 2 s" },
  { id: "busy", label: "5 a second" },
];

export const NETWORKS: readonly Choice<Network>[] = [
  { id: "steady", label: "steady" },
  { id: "drops", label: "drops out" },
];

export const PATHS: readonly Choice<Path>[] = [
  { id: "direct", label: "nothing" },
  { id: "idle", label: "idle timeout 20 s" },
  { id: "buffer", label: "buffering proxy" },
];

export const TABS: readonly Choice<Tab>[] = [
  { id: "front", label: "in front" },
  { id: "background", label: "hidden for a minute" },
];
