export interface Block {
  id: string;
  name: string;
  what: string;
  recognise: string;
  rules: string;
  mistake: string;
}

export interface Group {
  id: string;
  title: string;
  blocks: readonly Block[];
}

export interface Choice {
  pair: string;
  ask: string;
  yes: string;
  no: string;
}

export const FIELDS: readonly { key: "what" | "recognise" | "rules" | "mistake"; label: string }[] = [
  { key: "what", label: "What" },
  { key: "recognise", label: "Signs" },
  { key: "rules", label: "Rules" },
  { key: "mistake", label: "Mistake" },
];

export const GROUPS: readonly Group[] = [
  {
    id: "model",
    title: "The model",
    blocks: [
      {
        id: "entity",
        name: "Entity",
        what: "An object defined by an identity that stays the same while its attributes change.",
        recognise: "It has an id and a lifecycle: an order is placed, paid, cancelled. Two with equal attributes are still two.",
        rules: "Equal only when the ids are equal. State changes through methods named after business actions, which check the rules.",
        mistake: "A public setter for every field, so the rules for changing it live in whichever code calls the setters.",
      },
      {
        id: "value-object",
        name: "Value object",
        what: "An object defined only by its values, with no identity: money, an address, a date range.",
        recognise: "Any copy with equal values can replace it. Often a number with its unit, or fields that belong together.",
        rules: "Equal when all values are equal. Immutable, so a change creates a new value. Checked when created, so an invalid one never exists.",
        mistake: "A bare decimal or string in its place, so every caller repeats the checks and the unit or currency gets lost.",
      },
      {
        id: "event",
        name: "Domain event",
        what: "A record of a business fact that happened, named in the past tense: order placed, payment failed.",
        recognise: "Raised by the aggregate whose state changed. Carries the ids and facts its handlers need, and when it happened.",
        rules: "Immutable. Published only if its transaction commits, often through an outbox table written in the same transaction. Handlers may get it twice.",
        mistake: "Naming it after a data change (order updated) or an intent (place order), so handlers can't tell what happened.",
      },
    ],
  },
  {
    id: "lifecycle",
    title: "Life cycle",
    blocks: [
      {
        id: "aggregate",
        name: "Aggregate and root",
        what: "A group of entities and value objects loaded and saved as one unit. One entity, the root, is the only way in from outside.",
        recognise: "Its parts share invariants, rules that must hold at every commit, such as an order total that matches its lines.",
        rules: "As small as its invariants allow, other aggregates held by id, one aggregate changed per transaction, the rest updated through events (Vaughn Vernon's rules).",
        mistake: "One large aggregate for everything related, so unrelated changes conflict on save and every load reads too much.",
      },
      {
        id: "factory",
        name: "Factory",
        what: "Creates an aggregate or a complex value whole, with its invariants met, in one step.",
        recognise: "A creation method or a class of its own, used where a constructor would need outside data or a choice of type.",
        rules: "Returns a valid object or fails. Rebuilding from storage takes a separate path that keeps the stored id and raises no events.",
        mistake: "One where a constructor would do, or one that returns a half-built object for the caller to finish.",
      },
      {
        id: "repository",
        name: "Repository",
        what: "A collection-like interface that loads and saves whole aggregates and hides how they are stored.",
        recognise: "Finds by id, adds and saves. Takes and returns roots, never the objects inside them.",
        rules: "One per aggregate root. Interface in the domain, implementation in infrastructure. A save fails if the aggregate changed since it was loaded.",
        mistake: "One per table, so code can save part of an aggregate without its root and skip its rules.",
      },
    ],
  },
  {
    id: "rules",
    title: "Rules outside one object",
    blocks: [
      {
        id: "domain-service",
        name: "Domain service",
        what: "A stateless operation of the domain that isn't the responsibility of any single entity or value object.",
        recognise: "Named in the ubiquitous language, the vocabulary the business and the code share. Takes and returns domain objects, often from several aggregates.",
        rules: "Makes a decision and touches no database, network or clock. Each aggregate still answers for its own facts.",
        mistake: "Moving rules that read one aggregate into services until entities only hold data, an anemic domain model (Martin Fowler).",
      },
      {
        id: "policy",
        name: "Policy",
        what: "One version of a business rule that varies, behind an interface all versions share: the Strategy pattern, also known as Policy.",
        recognise: "Several versions of one rule apply at once, picked per customer, region or date. In event storming, a policy means a reaction: when this happens, do that.",
        rules: "Callers depend on the interface, and which version applies is data. Versions that differ only in numbers are settings.",
        mistake: "Branching on the case inside the entity, so every new version of the rule means editing the aggregate.",
      },
      {
        id: "specification",
        name: "Specification",
        what: "A named yes-or-no test of whether a candidate meets a business criterion (Evans and Fowler).",
        recognise: "Combines with and, or and not. Validates one object, selects the matching ones, or states what a new one must meet.",
        rules: "One meaning per criterion. When it also runs as a database query, the query and the in-memory test must agree.",
        mistake: "One for every condition. A test with one caller that reads one entity belongs on that entity.",
      },
    ],
  },
  {
    id: "use-cases",
    title: "Use cases",
    blocks: [
      {
        id: "app-service",
        name: "Application service",
        what: "Runs one use case: loads aggregates through repositories, calls them and domain services, saves them and owns the transaction.",
        recognise: "Called by a controller, a message consumer or a job. Talks to repositories, the clock and other systems.",
        rules: "Makes no business decision. If a domain expert would call a line a rule, it belongs in the domain.",
        mistake: "A business rule written here, so the next use case that does the same thing skips it.",
      },
    ],
  },
];

export const CHOICES: readonly Choice[] = [
  { pair: "Entity or value object", ask: "Does the business tell apart two with the same values?", yes: "entity", no: "value object" },
  { pair: "One aggregate or two", ask: "Must the rule hold at every commit, not a moment later?", yes: "one aggregate", no: "two, linked by events" },
  { pair: "Method or domain service", ask: "Does it need facts from more than one aggregate?", yes: "domain service", no: "method on the aggregate" },
  { pair: "Domain or application service", ask: "Would a domain expert call it a business rule?", yes: "domain service", no: "application service" },
  { pair: "Policy or settings", ask: "Do the versions differ in logic, not only in numbers?", yes: "policy", no: "settings" },
  { pair: "Factory or constructor", ask: "Does creating it need outside data or a choice of type?", yes: "factory", no: "constructor" },
  { pair: "Event or command", ask: "Has it already happened?", yes: "domain event", no: "command" },
];
