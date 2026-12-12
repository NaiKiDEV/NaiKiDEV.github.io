export type Owner = "system" | "library" | "kit";

export interface Item {
  name: string;
  what: string;
  varies?: string;
  owners: readonly Owner[];
}

export interface Group {
  id: string;
  title: string;
  items: readonly Item[];
}

export const OWNERS: readonly { id: Owner; name: string; what: string }[] = [
  {
    id: "system",
    name: "Design system",
    what: "The decisions: principles, foundations, tokens, component specifications, patterns, content rules and the process for changing them. It doesn't depend on any code.",
  },
  { id: "library", name: "Component library", what: "The implementation in code that applications install." },
  { id: "kit", name: "Design kit", what: "The implementation in the design tool that designers build screens from." },
];

export const LOOSE_NOTE = "The term design system is also used for all three together.";

export type TokenTier = "primitive" | "semantic" | "component";

export interface Token {
  tier: TokenTier;
  type: "color" | "dimension";
  value: string;
}

export const TOKENS: Readonly<Record<string, Token>> = {
  "color.red.600": { tier: "primitive", type: "color", value: "#b42a24" },
  "color.neutral.0": { tier: "primitive", type: "color", value: "#ffffff" },
  "radius.md": { tier: "primitive", type: "dimension", value: "8px" },
  "color.action.background": { tier: "semantic", type: "color", value: "{color.red.600}" },
  "color.text.on-action": { tier: "semantic", type: "color", value: "{color.neutral.0}" },
  "radius.control": { tier: "semantic", type: "dimension", value: "{radius.md}" },
  "button.primary.background": { tier: "component", type: "color", value: "{color.action.background}" },
  "button.primary.text": { tier: "component", type: "color", value: "{color.text.on-action}" },
  "button.radius": { tier: "component", type: "dimension", value: "{radius.control}" },
};

export const CHAINS: readonly string[] = ["button.primary.background", "button.primary.text", "button.radius"];

export const TIERS: readonly { id: TokenTier; name: string }[] = [
  { id: "primitive", name: "Primitive" },
  { id: "semantic", name: "Semantic" },
  { id: "component", name: "Component" },
];

export const GROUPS: readonly Group[] = [
  {
    id: "decisions",
    title: "Decisions and principles",
    items: [
      { name: "Scope", what: "The products, platforms and teams the system serves, and what it leaves out.", owners: ["system"] },
      { name: "Principles", what: "A short ranked list that settles disagreements between other decisions.", owners: ["system"] },
      { name: "Accessibility target", what: "The standard every part meets, for example WCAG 2.2 level AA.", owners: ["system"] },
      { name: "Decision log", what: "Each significant decision with its reason and date.", owners: ["system"] },
    ],
  },
  {
    id: "foundations",
    title: "Foundations",
    items: [
      {
        name: "Colour roles",
        what: "Colours named by role (action, surface, text, danger), with contrast checked: 4.5:1 for body text, 3:1 for large text and controls.",
        owners: ["system"],
      },
      { name: "Type scale", what: "Families, sizes, weights and line heights as a fixed set of steps.", owners: ["system"] },
      {
        name: "Spacing and sizing",
        what: "One scale for gaps, padding and control heights.",
        varies: "One density, or a compact and a comfortable set from the same scale.",
        owners: ["system"],
      },
      { name: "Layout grid", what: "Columns, gutters and breakpoints.", owners: ["system"] },
      { name: "Shape and elevation", what: "Radii, borders and shadows, with the layer each elevation stands for.", owners: ["system"] },
      { name: "Motion", what: "Durations and easings, and what changes when reduced motion is requested.", owners: ["system"] },
      { name: "Icons", what: "One set with its grid and sizes, and when an icon needs a text label.", owners: ["system"] },
      { name: "Focus indicator", what: "One visible focus style with at least 3:1 contrast against adjacent colours.", owners: ["system"] },
    ],
  },
  {
    id: "tokens",
    title: "Design tokens",
    items: [
      {
        name: "Token source",
        what: "Every foundation value as a named token in one format, such as the Design Tokens Community Group format.",
        varies: "Token files in a repository, or variables in the design tool that are exported from it.",
        owners: ["system"],
      },
      {
        name: "Tiers",
        what: "Primitive tokens for raw values, semantic tokens for roles, component tokens for the parts of components.",
        varies: "Two tiers or three; some systems add component tokens only for parts that can be themed.",
        owners: ["system"],
      },
      { name: "Naming scheme", what: "A fixed order of category, role, variant and state.", owners: ["system"] },
      { name: "Themes and modes", what: "A set of semantic values per brand, colour mode or density.", owners: ["system"] },
    ],
  },
  {
    id: "components",
    title: "Component specifications",
    items: [
      { name: "Inventory", what: "Every component with its status, from proposed to deprecated.", owners: ["system"] },
      { name: "Anatomy", what: "Names for the parts of each component, shared by design and code.", owners: ["system"] },
      { name: "Variants and sizes", what: "The versions each component allows.", owners: ["system"] },
      { name: "States", what: "Hover, focus, active, disabled, loading, error, empty and read-only, where they apply.", owners: ["system"] },
      { name: "Keyboard and roles", what: "Keys, roles and focus order, following the WAI-ARIA Authoring Practices.", owners: ["system"] },
      {
        name: "API contract",
        what: "Properties, slots (places for content) and events, named the same in the design kit and the component library.",
        owners: ["system"],
      },
    ],
  },
  {
    id: "patterns",
    title: "Patterns and content",
    items: [
      {
        name: "Patterns",
        what: "Recurring combinations of components, such as a form with validation or a confirmation before a destructive action.",
        varies: "Shipped as components, or documented only.",
        owners: ["system"],
      },
      { name: "Page templates", what: "Layouts for list, detail, form and settings pages.", owners: ["system"] },
      { name: "Voice and labels", what: "Tone, button labels, and the wording of errors and empty states.", owners: ["system"] },
      { name: "Formats", what: "How numbers, dates, times and money are written in each locale.", owners: ["system"] },
    ],
  },
  {
    id: "docs",
    title: "Documentation",
    items: [
      { name: "Component pages", what: "When to use a component and when not to, its states, accessibility notes and examples.", owners: ["system"] },
      { name: "Token reference", what: "Every token with its tier, its value in each mode and its intended use.", owners: ["system"] },
      { name: "Getting started", what: "How to install the component library, enable the design kit and ask for help.", owners: ["library", "kit"] },
      { name: "Changelog", what: "The changes in each release, with breaking changes marked.", owners: ["library", "kit"] },
    ],
  },
  {
    id: "library",
    title: "Component library",
    items: [
      {
        name: "Token build",
        what: "Tokens compiled into CSS custom properties and native platform formats.",
        varies: "References resolved to plain values, or kept as references between variables.",
        owners: ["library"],
      },
      {
        name: "Components",
        what: "Each specified component in code, with its states and accessibility behaviour.",
        varies: "Built on unstyled (headless) primitives, or written from scratch.",
        owners: ["library"],
      },
      {
        name: "Packages",
        what: "Published with semantic versions, where a new major version marks a breaking change.",
        varies: "One package or one per component; one library per platform or one shared across platforms.",
        owners: ["library"],
      },
      { name: "Playground", what: "Every component in every state outside an application, for example in Storybook.", owners: ["library"] },
      { name: "Tests", what: "Visual regression, accessibility and interaction tests.", owners: ["library"] },
      { name: "Migrations", what: "Upgrade guides and codemods (scripts that rewrite calling code) for breaking changes.", owners: ["library"] },
    ],
  },
  {
    id: "kit",
    title: "Design kit",
    items: [
      { name: "Variables", what: "Tokens as design tool variables, with a mode per theme.", owners: ["kit"] },
      { name: "Components", what: "Each component with the same variants, states and property names as the component library.", owners: ["kit"] },
      { name: "Example screens", what: "Common screens built from kit components, as starting points.", owners: ["kit"] },
      { name: "Releases", what: "Published versions that correspond to component library releases.", owners: ["kit"] },
    ],
  },
  {
    id: "process",
    title: "Process and governance",
    items: [
      {
        name: "Ownership",
        what: "Who maintains the system, makes decisions and answers questions.",
        varies: "A central team, contributions from product teams (federated), or a mix.",
        owners: ["system"],
      },
      { name: "Contribution", what: "How a team proposes a change and gets it released.", owners: ["system"] },
      {
        name: "Decision path",
        what: "For a new need: use an existing part, extend one, build a one-off, or add a component.",
        owners: ["system"],
      },
      {
        name: "Source of truth",
        what: "Which one is the reference when the design kit and the component library disagree.",
        varies: "The code, the design tool, or the written specification.",
        owners: ["system"],
      },
      { name: "Deprecation policy", what: "Notice period, replacement, and the version that removes the part.", owners: ["system"] },
      {
        name: "Adoption tracking",
        what: "Which applications and design files use which versions, and where they override the system.",
        owners: ["library", "kit"],
      },
    ],
  },
];
