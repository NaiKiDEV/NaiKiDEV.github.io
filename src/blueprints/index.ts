import type { Blueprint } from "./kit/types";

const modules = import.meta.glob<{ blueprint: Blueprint }>("./*/blueprint.ts", { eager: true });

export const BLUEPRINTS: readonly Blueprint[] = Object.values(modules)
  .map((m) => m.blueprint)
  .sort((a, b) => a.order - b.order);
