export interface HubNode {
  id: string;
  col: number;
  row: number;
  shape: "box" | "core" | "store" | "external";
}

export interface HubEdge {
  from: string;
  to: string;
  kind: "call" | "event";
}

export interface HubDiagram {
  id: string;
  nodes: HubNode[];
  edges: HubEdge[];
}

import type { SealedModel } from "./sealed";

export type DestinationKind = "project" | "private" | "library" | "contact";

export const NOTE_KINDS: readonly DestinationKind[] = ["private", "contact"];

export interface Destination {
  id: string;
  kind: DestinationKind;
  label: string;
  sub?: string;
  href: string;
  featured?: boolean;
  diagram?: HubDiagram;
  model?: SealedModel;
}

export interface HubData {
  destinations: Destination[];
  entries: number;
}
