import type { AstroUserConfig } from "astro";
import { lineId, lineRef } from "./source";

type ShikiTransformer = NonNullable<NonNullable<NonNullable<AstroUserConfig["markdown"]>["shikiConfig"]>["transformers"]>[number];

export function numberedLines(file: string, start: number): ShikiTransformer {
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
        },
      };
    },
  };
}
