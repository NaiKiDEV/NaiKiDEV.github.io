import type { AstroUserConfig } from "astro";

type ShikiTransformer = NonNullable<NonNullable<NonNullable<AstroUserConfig["markdown"]>["shikiConfig"]>["transformers"]>[number];
type Root = Parameters<NonNullable<ShikiTransformer["root"]>>[0];
type Element = Extract<Root["children"][number], { type: "element" }>;

function span(className: string, text: string, hidden: boolean): Element {
  return {
    type: "element",
    tagName: "span",
    properties: hidden ? { className: [className], ariaHidden: "true" } : { className: [className] },
    children: [{ type: "text", value: text }],
  };
}

function copyButton(): Element {
  return {
    type: "element",
    tagName: "button",
    properties: { type: "button", className: ["copy"], dataCopy: "", ariaLabel: "Copy code" },
    children: [
      span("copy-idle", "Copy", false),
      span("copy-done", "Copied", true),
      span("copy-fail", "Failed", true),
      { type: "element", tagName: "span", properties: { className: ["copy-status"], role: "status" }, children: [] },
    ],
  };
}

export function codeCopy(): ShikiTransformer {
  return {
    name: "code-copy",
    root(root) {
      const block: Element = {
        type: "element",
        tagName: "div",
        properties: { className: ["code-block"] },
        children: [...(root.children as Element[]), copyButton()],
      };
      return { ...root, children: [block] };
    },
  };
}
