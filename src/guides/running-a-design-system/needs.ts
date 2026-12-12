export type ProductId = "box-office" | "customer-site" | "staff-tools";

export const PRODUCTS: readonly { id: ProductId; label: string; name: string }[] = [
  { id: "box-office", label: "Box office", name: "box office" },
  { id: "customer-site", label: "Customer site", name: "customer site" },
  { id: "staff-tools", label: "Staff tools", name: "staff tools" },
];

export const HOME: ProductId = "box-office";

export interface Need {
  readonly id: string;
  readonly label: string;
  readonly existing: string | null;
  readonly extend: string | null;
  readonly products: readonly ProductId[];
}

export const NEEDS: readonly Need[] = [
  { id: "refund", label: "Confirm a refund", existing: "the confirmation dialog", extend: null, products: ["box-office"] },
  { id: "access", label: "Wheelchair spaces", existing: null, extend: "a new seat type", products: ["box-office", "customer-site"] },
  { id: "hold", label: "Time left on a hold", existing: null, extend: null, products: ["box-office"] },
  { id: "dates", label: "Show dates", existing: null, extend: null, products: ["box-office", "customer-site", "staff-tools"] },
];

export const START_NEED = "hold";

export type Outcome = "use" | "extend" | "add" | "oneoff";

export const OUTCOMES: readonly { id: Outcome; label: string }[] = [
  { id: "use", label: "Use it" },
  { id: "extend", label: "Extend it" },
  { id: "add", label: "Add a component" },
  { id: "oneoff", label: "Build a one-off" },
];

export const QUESTIONS = [
  "Does an existing part do this?",
  "Would a new variant or property of a part do it?",
  "Does another product need it?",
] as const;

export type Answer = "yes" | "no" | null;

export interface Walk {
  readonly answers: readonly Answer[];
  readonly details: readonly string[];
  readonly outcome: Outcome;
  readonly home: string;
}

function join(items: readonly string[]): string {
  return items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

export function needOf(id: string): Need {
  return NEEDS.find((n) => n.id === id) ?? NEEDS[0];
}

export function walk(need: Need, products: readonly ProductId[]): Walk {
  if (need.existing) {
    return { answers: ["yes", null, null], details: [`Yes, ${need.existing}`, "", ""], outcome: "use", home: "Lives in the design system" };
  }
  if (need.extend) {
    return { answers: ["no", "yes", null], details: ["No", `Yes, ${need.extend}`, ""], outcome: "extend", home: "Lives in the design system" };
  }
  const others = PRODUCTS.filter((p) => p.id !== HOME && products.includes(p.id)).map((p) => `the ${p.name}`);
  if (others.length) {
    return { answers: ["no", "no", "yes"], details: ["No", "No", `Yes, ${join(others)}`], outcome: "add", home: "Lives in the design system" };
  }
  return { answers: ["no", "no", "no"], details: ["No", "No", "No"], outcome: "oneoff", home: "Lives in the box office app" };
}
