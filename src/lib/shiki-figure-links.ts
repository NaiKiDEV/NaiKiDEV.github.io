import type { AstroUserConfig } from "astro";

type ShikiTransformer = NonNullable<NonNullable<NonNullable<AstroUserConfig["markdown"]>["shikiConfig"]>["transformers"]>[number];

const MARKER = /\s*\/\/\s*\[!fig ([\w-]+)\]\s*$/;
const META = /(?:^|\s)fig=([\w-]+)/;

export function figureLinks(): ShikiTransformer {
  let parts = new Map<number, string>();

  return {
    name: "figure-links",
    preprocess(code) {
      parts = new Map();
      if (!META.test(this.options.meta?.__raw ?? "")) return code;
      return code
        .split("\n")
        .map((text, index) => {
          const match = MARKER.exec(text);
          if (!match) return text;
          parts.set(index + 1, match[1]);
          return text.slice(0, match.index);
        })
        .join("\n");
    },
    pre(node) {
      const figure = META.exec(this.options.meta?.__raw ?? "")?.[1];
      if (figure) node.properties["data-fig"] = figure;
    },
    line(node, line) {
      const part = parts.get(line);
      if (part) node.properties["data-fig-part"] = part;
    },
  };
}
