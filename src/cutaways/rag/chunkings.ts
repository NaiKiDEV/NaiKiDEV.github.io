import type { ChunkingSpec } from "./types.ts";

export const CHUNKINGS: readonly ChunkingSpec[] = [
  { id: "sections", label: "Sections", kind: "sections", size: 200, overlap: 0, headers: false, parents: false },
  { id: "sections-headers", label: "Sections with headers", kind: "sections", size: 200, overlap: 0, headers: true, parents: false },
  { id: "fixed-100", label: "Fixed 100", kind: "fixed", size: 100, overlap: 0, headers: false, parents: false },
  { id: "fixed-200", label: "Fixed 200", kind: "fixed", size: 200, overlap: 0, headers: false, parents: false },
  { id: "fixed-200-overlap", label: "Fixed 200, overlap 50", kind: "fixed", size: 200, overlap: 50, headers: false, parents: false },
  { id: "fixed-400", label: "Fixed 400", kind: "fixed", size: 400, overlap: 0, headers: false, parents: false },
  { id: "small-parents", label: "Small with parents", kind: "sections", size: 60, overlap: 0, headers: false, parents: true },
];

export type ChunkingId = (typeof CHUNKINGS)[number]["id"];

export function chunking(id: string): ChunkingSpec {
  const spec = CHUNKINGS.find((c) => c.id === id);
  if (!spec) throw new Error(`Unknown chunking ${id}`);
  return spec;
}
