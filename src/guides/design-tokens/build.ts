import { aliasOf, cssName, resolve, type Resolved } from "../kit/resolve.ts";
import { BOX_OFFICE, type Mode, type Tier, type TokenDef } from "../kit/tokens.ts";

export type Output = "resolved" | "references";

export const CHOICES = {
  mode: [
    { id: "light", label: "Light" },
    { id: "dark", label: "Dark" },
  ],
  output: [
    { id: "resolved", label: "Resolved values" },
    { id: "references", label: "References" },
  ],
} as const;

export const START = { mode: "light" as Mode, output: "resolved" as Output };

const PRIMITIVES = ["color.red.300", "color.red.600"] as const;
const SEMANTIC = ["color.action.background"] as const;
const COMPONENTS = ["button.primary.background", "seat.selected.background"] as const;

const EXCERPT: readonly { path: string; tier: Tier }[] = [
  ...PRIMITIVES.map((path) => ({ path, tier: "primitive" as Tier })),
  ...SEMANTIC.map((path) => ({ path, tier: "semantic" as Tier })),
  ...COMPONENTS.map((path) => ({ path, tier: "component" as Tier })),
];

function def(path: string, tier: Tier): TokenDef {
  const found = BOX_OFFICE[tier][path];
  if (!found) throw new Error(`Unknown token ${path}`);
  return found;
}

function raw(path: string, tier: Tier, mode: Mode): string {
  const value = def(path, tier).value;
  return typeof value === "string" ? value : value[mode];
}

function srgb(hex: string): Record<string, unknown> {
  const h = hex.replace("#", "");
  const components = [0, 2, 4].map((i) => Number((parseInt(h.slice(i, i + 2), 16) / 255).toFixed(3)));
  return { colorSpace: "srgb", components, hex };
}

type Tree = { [key: string]: Tree | unknown };

function place(tree: Tree, path: string, token: unknown): void {
  const keys = path.split(".");
  let at = tree;
  for (const key of keys.slice(0, -1)) at = (at[key] ??= {}) as Tree;
  at[keys[keys.length - 1]] = token;
}

function json(tree: Tree): string {
  return JSON.stringify(tree, null, 2).replace(/\[\s+([^[\]]*?)\s+\]/g, (_, inner: string) => `[${inner.split(/,\s+/).join(", ")}]`);
}

function primitivesFile(): string {
  const reds: Tree = {};
  for (const path of PRIMITIVES) reds[path.split(".").pop() ?? ""] = { $value: srgb(raw(path, "primitive", "light")) };
  return json({ color: { $type: "color", red: reds } });
}

function aliasFile(paths: readonly string[], tier: Tier, mode: Mode): string {
  const tree: Tree = {};
  for (const path of paths) place(tree, path, { $type: def(path, tier).type, $value: raw(path, tier, mode) });
  return json(tree);
}

export interface FileLine {
  readonly text: string;
  readonly token: string | null;
}

export interface TokenFile {
  readonly name: string;
  readonly mode: Mode | null;
  readonly lines: readonly FileLine[];
}

export function fileLines(text: string): FileLine[] {
  const keys: string[] = [];
  return text.split("\n").map((line) => {
    const key = /^\s*"([^"]+)":/.exec(line)?.[1];
    const opens = line.endsWith("{");
    const holds = key === "hex" || (key === "$value" && !opens);
    const token = holds ? keys.filter((k) => k && k !== "$value").join(".") : null;
    if (opens) keys.push(key ?? "");
    else if (/^\s*}/.test(line)) keys.pop();
    return { text: line, token };
  });
}

export const FILES: readonly TokenFile[] = [
  { name: "primitives.tokens.json", mode: null, lines: fileLines(primitivesFile()) },
  { name: "light.tokens.json", mode: "light", lines: fileLines(aliasFile(SEMANTIC, "semantic", "light")) },
  { name: "dark.tokens.json", mode: "dark", lines: fileLines(aliasFile(SEMANTIC, "semantic", "dark")) },
  { name: "components.tokens.json", mode: null, lines: fileLines(aliasFile(COMPONENTS, "component", "light")) },
];

export interface CssLine {
  readonly name: string;
  readonly value: string;
}

export interface CssBlock {
  readonly selector: string;
  readonly mode: Mode;
  readonly lines: readonly CssLine[];
}

function written(path: string, tier: Tier, mode: Mode, output: Output, resolved: Resolved): string {
  if (output === "resolved") return resolved.get(path)?.value ?? "";
  const value = raw(path, tier, mode);
  const target = aliasOf(value);
  return target ? `var(${cssName(target)})` : value;
}

export function css(output: Output): readonly CssBlock[] {
  const light = resolve(BOX_OFFICE, { mode: "light" });
  const dark = resolve(BOX_OFFICE, { mode: "dark" });
  const root = EXCERPT.map(({ path, tier }) => ({ name: cssName(path), value: written(path, tier, "light", output, light) }));
  const night = EXCERPT.flatMap(({ path, tier }) => {
    const before = written(path, tier, "light", output, light);
    const after = written(path, tier, "dark", output, dark);
    return before === after ? [] : [{ name: cssName(path), value: after }];
  });
  return [
    { selector: ":root", mode: "light", lines: root },
    { selector: output === "resolved" ? '[data-mode="dark"]' : ':root[data-mode="dark"]', mode: "dark", lines: night },
  ];
}

export const OUTPUTS: readonly Output[] = ["resolved", "references"];

export const OPEN = " {";

export const CLOSE = "}";

export function declaration(line: CssLine): string {
  return `${line.name}: ${line.value};`;
}

export interface Chain {
  readonly files: readonly { file: string; token: string }[];
  readonly css: readonly { mode: Mode; name: string }[];
}

export function chain(mode: Mode, output: Output): Chain {
  const [part] = COMPONENTS;
  const role = aliasOf(raw(part, "component", mode)) ?? "";
  const step = aliasOf(raw(role, "semantic", mode)) ?? "";
  const file = (token: string) => FILES.find((f) => (f.mode === null || f.mode === mode) && f.lines.some((line) => line.token === token))?.name ?? "";
  const written = new Set(css(output).find((block) => block.mode === mode)?.lines.map((line) => line.name));
  const at = (token: string) => ({ mode: written.has(cssName(token)) ? mode : ("light" as Mode), name: cssName(token) });
  return {
    files: [step, role, part].map((token) => ({ file: file(token), token })),
    css: (output === "references" ? [step, role, part] : [part]).map(at),
  };
}
