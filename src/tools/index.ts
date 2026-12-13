import { url } from "../lib/url";
import type { Preset, Tool, ToolLink } from "./kit/types";

const modules = import.meta.glob<{ tool: Tool<Preset> }>("./*/tool.ts", { eager: true });

export const TOOLS: readonly Tool<Preset>[] = Object.values(modules)
  .map((m) => m.tool)
  .sort((a, b) => a.order - b.order);

export function toolHref(slug: string): string {
  return url(`/tools/${slug}/`);
}

function link(tool: Tool<Preset> | undefined): ToolLink | null {
  return tool ? { slug: tool.slug, title: tool.title, href: toolHref(tool.slug) } : null;
}

export function toolNav(slug: string): { previous: ToolLink | null; next: ToolLink | null } {
  const at = TOOLS.findIndex((t) => t.slug === slug);
  return { previous: link(TOOLS[at - 1]), next: link(TOOLS[at + 1]) };
}
