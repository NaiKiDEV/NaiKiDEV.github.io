import { varName } from "../kit/resolve.ts";

export type SizeId = "small" | "medium" | "large";

export interface Size {
  readonly id: SizeId;
  readonly label: string;
  readonly height: number;
  readonly field: number;
  readonly font: string;
}

export const SIZES: readonly Size[] = [
  { id: "small", label: "Small", height: 28, field: 40, font: "font.size.200" },
  { id: "medium", label: "Medium", height: 36, field: 48, font: "font.size.300" },
  { id: "large", label: "Large", height: 44, field: 56, font: "font.size.400" },
];

export function sizeStyle(id: SizeId): string {
  const size = SIZES.find((s) => s.id === id) ?? SIZES[1];
  return `--cp-h:${size.height}px;--cp-field:${size.field}px;--cp-font:var(${varName(size.font)})`;
}

export const STEPPER = {
  label: "Tickets",
  min: 1,
  max: 6,
  value: 2,
  priceCents: 3000,
  hint: "At most 6 per order.",
  error: "Choose from 1 to 6 tickets.",
  fewer: "One ticket fewer",
  more: "One ticket more",
} as const;

export function money(cents: number): string {
  return (cents / 100).toFixed(2);
}

export const PARTS = [
  { id: "a-label", label: "Label" },
  { id: "a-decrease", label: "Decrease button" },
  { id: "a-value", label: "Value field" },
  { id: "a-increase", label: "Increase button" },
  { id: "a-message", label: "Message line" },
] as const;

export type UseId = "default" | "readonly" | "disabled";

export const USES: readonly { id: UseId; label: string }[] = [
  { id: "default", label: "Default" },
  { id: "readonly", label: "Read-only" },
  { id: "disabled", label: "Disabled" },
];

export type StateId = "default" | "hover" | "focus" | "active" | "disabled" | "loading" | "error" | "empty" | "readonly";

export const STATES: readonly { id: StateId; label: string }[] = [
  { id: "default", label: "Default" },
  { id: "hover", label: "Hover" },
  { id: "focus", label: "Focus" },
  { id: "active", label: "Active" },
  { id: "disabled", label: "Disabled" },
  { id: "loading", label: "Loading" },
  { id: "error", label: "Error" },
  { id: "empty", label: "Empty" },
  { id: "readonly", label: "Read-only" },
];

export type ComponentId = "button" | "stepper" | "seat" | "list";

export const COMPONENTS: readonly { id: ComponentId; label: string; states: readonly StateId[] }[] = [
  { id: "button", label: "Button", states: ["default", "hover", "focus", "active", "disabled", "loading"] },
  { id: "stepper", label: "Stepper", states: ["default", "hover", "focus", "active", "disabled", "error", "readonly"] },
  { id: "seat", label: "Seat", states: ["default", "hover", "focus", "active", "disabled"] },
  { id: "list", label: "Show list", states: ["default", "hover", "focus", "active", "loading", "error", "empty"] },
];

export const MATRIX = {
  pay: "Pay 90.00",
  paying: "Paying",
  invalid: "8",
  listError: "Shows couldn't be loaded.",
  retry: "Try again",
  listEmpty: "No shows on this date.",
  none: "Doesn't apply",
  specified: "Specified",
} as const;

export const MODES = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
] as const;

export interface ApiRow {
  readonly name: string;
  readonly part: "api-prop" | "api-slot" | "api-event" | "api-state";
  readonly values: string;
  readonly fallback: string;
  readonly kit: string;
  readonly library: string;
}

export const API: readonly ApiRow[] = [
  { name: "label", part: "api-prop", values: "Text", fallback: "None, required", kit: "Text", library: "Property" },
  { name: "value", part: "api-prop", values: "Whole number", fallback: "The minimum", kit: "Text", library: "Property" },
  { name: "min", part: "api-prop", values: "Whole number", fallback: "0", kit: "Not in the design kit", library: "Property" },
  { name: "max", part: "api-prop", values: "Whole number", fallback: "None", kit: "Not in the design kit", library: "Property" },
  { name: "size", part: "api-prop", values: "small, medium, large", fallback: "medium", kit: "Choice", library: "Property" },
  { name: "disabled", part: "api-prop", values: "on, off", fallback: "off", kit: "Switch", library: "Property" },
  { name: "readonly", part: "api-prop", values: "on, off", fallback: "off", kit: "Switch", library: "Property" },
  { name: "error", part: "api-prop", values: "Text", fallback: "None", kit: "Text", library: "Property" },
  { name: "hint", part: "api-slot", values: "Any content", fallback: "None", kit: "Slot", library: "Slot" },
  { name: "change", part: "api-event", values: "The new value", fallback: "", kit: "Not in the design kit", library: "Event" },
  { name: "state", part: "api-state", values: "default, hover, focus, active", fallback: "default", kit: "Choice", library: "From the browser" },
];

export const LAYER_NAMES = [
  { id: "primitive", label: "Primitive" },
  { id: "styled", label: "Styled component" },
  { id: "pattern", label: "Pattern" },
] as const;

export const LAYERS = [
  {
    layers: ["styled"],
    publishes: "Styled components",
    applications: "Use the system's look through one API.",
    cost: "A different look can't reuse the behaviour, because it lives inside the styled components.",
  },
  {
    layers: ["primitive", "styled"],
    publishes: "Primitives and styled components",
    applications: "Build a different look on the same keyboard and focus behaviour.",
    cost: "Two APIs to design, document and version.",
  },
  {
    layers: ["primitive", "styled", "pattern"],
    publishes: "Primitives, styled components and patterns",
    applications: "Reuse whole flows, such as choosing tickets and paying.",
    cost: "Patterns follow product decisions, so the library changes and releases more often.",
  },
] as const;
