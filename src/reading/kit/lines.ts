import type { AstroUserConfig } from "astro";
import { lineId, lineRef, type Tone } from "./source";

type ShikiTransformer = NonNullable<NonNullable<NonNullable<AstroUserConfig["markdown"]>["shikiConfig"]>["transformers"]>[number];

export function numberedLines(file: string, start: number, marks?: ReadonlyMap<string, Tone>): ShikiTransformer {
  return {
    name: "reading-numbered-lines",
    line(node, line) {
      const n = start + line - 1;
      return {
        ...node,
        properties: {
          ...node.properties,
          id: lineId(file, n),
          dataLn: String(n),
          dataRef: lineRef(file, n),
          dataMark: marks?.get(lineRef(file, n)),
        },
      };
    },
  };
}
