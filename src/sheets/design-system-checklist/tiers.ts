import { CHAINS, TIERS, TOKENS, type Token } from "./data";

export interface Cell {
  code: string;
  note: string;
  swatch: string | null;
}

export interface Row {
  key: string;
  label: string;
  mark: "first" | "tier" | "out" | "last";
  cells: Cell[];
}

const reference = (value: string): string | null => {
  const match = /^\{(.+)\}$/.exec(value);
  return match?.[1] ?? null;
};

function token(name: string): Token {
  const t = TOKENS[name];
  if (!t) throw new Error(`Unknown token "${name}".`);
  return t;
}

function resolve(name: string): { path: string[]; value: string; type: Token["type"] } {
  const path = [name];
  let current = token(name);
  let next = reference(current.value);
  while (next) {
    if (path.includes(next)) throw new Error(`Token alias loop at "${next}".`);
    path.push(next);
    current = token(next);
    next = reference(current.value);
  }
  return { path, value: current.value, type: current.type };
}

const swatch = (type: Token["type"], value: string): string => (type === "color" ? `background:${value}` : `border-top-left-radius:${value}`);

export function tierRows(): Row[] {
  const chains = CHAINS.map((name) => ({ name, ...resolve(name) }));
  const tiers: Row[] = TIERS.map((tier, i) => ({
    key: tier.id,
    label: `${tier.name} tokens`,
    mark: i === 0 ? "first" : "tier",
    cells: chains.map((c) => {
      const name = c.path.find((n) => token(n).tier === tier.id) ?? "";
      const raw = name ? token(name).value : "";
      return { code: name, note: raw, swatch: name && !reference(raw) ? swatch(c.type, raw) : null };
    }),
  }));
  return [
    ...tiers,
    {
      key: "library",
      label: "Component library",
      mark: "out",
      cells: chains.map((c) => ({ code: `--${c.name.replaceAll(".", "-")}`, note: c.value, swatch: swatch(c.type, c.value) })),
    },
    {
      key: "kit",
      label: "Design kit",
      mark: "last",
      cells: chains.map((c) => ({ code: c.name.replaceAll(".", "/"), note: c.value, swatch: swatch(c.type, c.value) })),
    },
  ];
}
