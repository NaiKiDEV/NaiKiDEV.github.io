export type Neighbour = "catalogue" | "memberships" | "legacy" | "payments" | "psp" | "entry";
export type Relationship = "conformist" | "partnership" | "layer" | "customer-supplier" | "published language";

export const RELATIONSHIPS: Readonly<Record<Neighbour, Relationship>> = {
  catalogue: "conformist",
  memberships: "partnership",
  legacy: "layer",
  payments: "customer-supplier",
  psp: "layer",
  entry: "published language",
};

export const WORK: Readonly<Record<Relationship, string>> = {
  conformist: "every use of it",
  partnership: "released together",
  layer: "one rule in the layer",
  "customer-supplier": "agreed before release",
  "published language": "none",
};

export const RENAMES: Readonly<Record<Neighbour, readonly [string, string]>> = {
  catalogue: ["on sale", "open"],
  memberships: ["active", "current"],
  legacy: ["PAID", "SETTLED"],
  payments: ["captured", "paid"],
  psp: ["succeeded", "paid"],
  entry: ["sold", "confirmed"],
};

export interface Line {
  readonly with: Neighbour;
  readonly what: string;
  readonly work: string;
}

export class MapWorld {
  readonly lines: Line[] = [];
  readonly words: Record<Neighbour, string>;
  sold: boolean;
  mode: "sale" | "rename";
  salesSays = { show: RENAMES.catalogue[0], member: RENAMES.memberships[0], order: RENAMES.entry[0] };

  constructor(mode: "sale" | "rename") {
    this.mode = mode;
    this.sold = mode === "rename";
    this.words = Object.fromEntries(Object.entries(RENAMES).map(([id, [old]]) => [id, old])) as Record<Neighbour, string>;
  }

  rename(from: Neighbour): void {
    const [old, next] = RENAMES[from];
    this.words[from] = next;
    if (from === "catalogue") this.salesSays.show = next;
    if (from === "memberships") this.salesSays.member = next;
    if (from === "entry") this.salesSays.order = next;
    this.lines.push({ with: from, what: `${old} is now ${next}`, work: WORK[RELATIONSHIPS[from]] });
  }

  cross(to: Neighbour, what: string, work: string): void {
    this.lines.push({ with: to, what, work });
  }
}
