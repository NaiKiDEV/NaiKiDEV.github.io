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

export type DestinationKind = "project" | "private" | "writing" | "patterns" | "contact";

export const NOTE_KINDS: readonly DestinationKind[] = ["private", "writing", "patterns", "contact"];

export interface Destination {
  id: string;
  kind: DestinationKind;
  label: string;
  sub?: string;
  href: string;
  featured?: boolean;
  diagram?: HubDiagram;
}

export interface HubData {
  destinations: Destination[];
  posts: number;
}
