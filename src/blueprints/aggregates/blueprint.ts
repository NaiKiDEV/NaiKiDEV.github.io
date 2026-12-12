import type { Blueprint } from "../kit/types";

const buyerA = { x: 70, y: 12, w: 150, h: 40 };
const buyerB = { x: 420, y: 12, w: 150, h: 40 };
const api = { x: 270, y: 100, w: 180, h: 46 };
const db = { x: 295, y: 500, w: 130, h: 64 };

export const blueprint: Blueprint = {
  slug: "aggregates",
  title: "Aggregates",
  summary: "How a domain model is cut into units that change in one transaction, and how rules between those units are kept.",
  topics: ["domain", "state"],
  order: 5,
  size: { w: 720, h: 620 },
  intro: [
    "An aggregate is a group of domain objects that is loaded and saved as one unit. One object is its root, and code outside the boundary changes the group only through it. The root checks the aggregate's rules (invariants) on every change. Each transaction saves one aggregate, and the save fails if another transaction saved it since it was loaded, so the rules hold at every commit. A rule that spans aggregates holds a moment later instead, or is left to the database. The variants differ in how large the aggregates are and in how much of the rule checking is left to the database.",
    "The examples come from the sales side of a ticketing service, which must never sell a seat twice for a performance, caps an order at six seats, and releases held seats when an order is not paid within ten minutes.",
  ],
  pieces: [
    { id: "buyer-a", label: "Buyer A", sub: "box office app", shape: "actor" },
    { id: "buyer-b", label: "Buyer B", sub: "box office app", shape: "actor" },
    { id: "api", label: "Tickets API", sub: "application service" },
    { id: "buy", label: "Buy seats", sub: "script" },
    { id: "add", label: "Add a seat", sub: "script" },
    { id: "job", label: "Expiry job", sub: "every minute" },
    { id: "performance", label: "Performance", sub: "aggregate root", shape: "core" },
    { id: "seat", label: "Seat", sub: "entity, 480 of them" },
    { id: "seatid", label: "Seat id", sub: "value object" },
    { id: "money", label: "Money", sub: "value object" },
    { id: "order", label: "Order", sub: "aggregate root", shape: "core" },
    { id: "hold", label: "Seat hold", sub: "root, one per seat", shape: "core" },
    { id: "perf-repo", label: "Performances", sub: "repository", shape: "port" },
    { id: "order-repo", label: "Orders", sub: "repository", shape: "port" },
    { id: "hold-repo", label: "Seat holds", sub: "repository", shape: "port" },
    { id: "db", label: "Database", sub: "seats, orders", shape: "store" },
  ],
  regions: [
    { id: "perf-agg", label: "Performance aggregate" },
    { id: "order-agg", label: "Order aggregate" },
    { id: "hold-agg", label: "Seat hold aggregate" },
  ],
  arrows: [
    { id: "c-a-api", from: "buyer-a", to: "api", kind: "call" },
    { id: "c-b-api", from: "buyer-b", to: "api", kind: "call" },

    { id: "c-api-buy", from: "api", to: "buy", kind: "call" },
    { id: "c-api-add", from: "api", to: "add", kind: "call" },
    { id: "c-buy-db", from: "buy", to: "db", kind: "call" },
    { id: "c-add-db", from: "add", to: "db", kind: "call" },
    { id: "c-job-db", from: "job", to: "db", kind: "call" },

    { id: "c-api-perf", from: "api", to: "performance", kind: "call" },
    { id: "c-api-prepo", from: "api", to: "perf-repo", kind: "call" },
    { id: "c-prepo-db", from: "perf-repo", to: "db", kind: "call" },
    { id: "c-job-prepo", from: "job", to: "perf-repo", kind: "call" },
    { id: "c-job-perf", from: "job", to: "performance", kind: "call" },

    { id: "c-api-order", from: "api", to: "order", kind: "call" },
    { id: "c-api-orepo", from: "api", to: "order-repo", kind: "call" },
    { id: "c-orepo-db", from: "order-repo", to: "db", kind: "call" },
    { id: "c-job-orepo", from: "job", to: "order-repo", kind: "call" },
    { id: "c-job-order", from: "job", to: "order", kind: "call", bend: 22 },

    { id: "c-api-hold", from: "api", to: "hold", kind: "call" },
    { id: "c-api-hrepo", from: "api", to: "hold-repo", kind: "call" },
    { id: "c-hrepo-db", from: "hold-repo", to: "db", kind: "call" },

    { id: "e-order-job", from: "order", to: "job", kind: "event", bend: 22 },
    { id: "e-order-hold", from: "order", to: "hold", kind: "event", label: "order expired" },
  ],
  variants: [
    {
      id: "script",
      label: "Transaction script",
      pieces: {
        "buyer-a": buyerA,
        "buyer-b": buyerB,
        api,
        buy: { x: 120, y: 230, w: 170, h: 46 },
        add: { x: 430, y: 230, w: 170, h: 46 },
        db: { x: 295, y: 380, w: 130, h: 64 },
        job: { x: 520, y: 500, w: 150, h: 46 },
      },
      regions: {},
      subs: { api: "routes requests" },
      arrows: ["c-a-api", "c-b-api", "c-api-buy", "c-api-add", "c-buy-db", "c-add-db", "c-job-db"],
    },
    {
      id: "big",
      label: "One big aggregate",
      pieces: {
        "buyer-a": buyerA,
        "buyer-b": buyerB,
        api,
        seat: { x: 120, y: 230, w: 200, h: 44 },
        seatid: { x: 120, y: 286, w: 95, h: 44 },
        money: { x: 225, y: 286, w: 95, h: 44 },
        performance: { x: 400, y: 236, w: 140, h: 46 },
        "perf-repo": { x: 285, y: 400, w: 150, h: 42 },
        job: { x: 520, y: 400, w: 150, h: 46 },
        db,
      },
      regions: {
        "perf-agg": { x: 100, y: 196, w: 560, h: 150 },
      },
      subs: { db: "seats by show" },
      arrows: ["c-a-api", "c-b-api", "c-api-perf", "c-api-prepo", "c-prepo-db", "c-job-prepo", "c-job-perf"],
    },
    {
      id: "small",
      label: "Small aggregates",
      pieces: {
        "buyer-a": buyerA,
        "buyer-b": buyerB,
        api,
        seatid: { x: 36, y: 230, w: 110, h: 44 },
        money: { x: 36, y: 286, w: 110, h: 44 },
        order: { x: 160, y: 236, w: 124, h: 46 },
        hold: { x: 430, y: 236, w: 140, h: 46 },
        "order-repo": { x: 190, y: 400, w: 130, h: 42 },
        "hold-repo": { x: 400, y: 400, w: 140, h: 42 },
        job: { x: 20, y: 506, w: 150, h: 46 },
        db,
      },
      regions: {
        "order-agg": { x: 20, y: 196, w: 290, h: 150 },
        "hold-agg": { x: 410, y: 196, w: 290, h: 106 },
      },
      labels: { job: "Expiry process" },
      subs: { job: "on order placed", db: "orders, seat holds" },
      arrows: [
        "c-a-api",
        "c-b-api",
        "c-api-order",
        "c-api-orepo",
        "c-orepo-db",
        "c-api-hold",
        "c-api-hrepo",
        "c-hrepo-db",
        "c-job-orepo",
        "c-job-order",
        "e-order-job",
        "e-order-hold",
      ],
    },
    {
      id: "pragmatic",
      label: "Order + unique index",
      pieces: {
        "buyer-a": buyerA,
        "buyer-b": buyerB,
        api,
        seatid: { x: 170, y: 230, w: 110, h: 44 },
        money: { x: 170, y: 286, w: 110, h: 44 },
        order: { x: 400, y: 236, w: 140, h: 46 },
        "order-repo": { x: 285, y: 400, w: 150, h: 42 },
        job: { x: 520, y: 400, w: 150, h: 46 },
        db,
      },
      regions: {
        "order-agg": { x: 150, y: 196, w: 480, h: 150 },
      },
      subs: { db: "unique seat index" },
      arrows: ["c-a-api", "c-b-api", "c-api-order", "c-api-orepo", "c-orepo-db", "c-job-orepo", "c-job-order"],
    },
  ],
  scenarios: [
    { id: "same", label: "Same seat", tone: "write" },
    { id: "pair", label: "Different seats", tone: "write" },
    { id: "six", label: "A seventh seat", tone: "write" },
    { id: "expire", label: "Unpaid order", tone: "event" },
  ],
  sections: [
    {
      id: "transaction-script",
      title: "Transaction script",
      variant: "script",
      focus: ["buy", "db"],
      play: "same",
      body: [
        "A transaction script has no domain model. [[buy|Each operation is one script]] that opens a transaction, reads the rows it needs, checks the rules in code and writes the rows back. It locks the seat rows as it reads them, so when two buyers ask for the same seat at once, the second transaction waits for the first to commit and then finds the seat taken.",
        "This is enough for a service with few rules, because each script reads top to bottom and the database's row locks handle concurrency.",
      ],
    },
    {
      id: "scattered-rules",
      title: "Where the rules end up",
      variant: "script",
      focus: ["buy", "add", "job"],
      play: "six",
      body: [
        "Every script that changes seats repeats the checks it needs. [[buy|Buy seats]] compares the request with the limit of six, and [[add|Add a seat]] counts the order's seats again for the same limit. [[job|The expiry job]] releases seats with one update statement whose condition encodes the ten-minute rule.",
        "Nothing ties the copies together, so when the limit changes, every script that adds seats needs the edit, and tests of the other scripts will not catch a missed one.",
      ],
    },
    {
      id: "boundary",
      title: "An aggregate",
      variant: "big",
      focus: ["perf-agg"],
      play: "six",
      body: [
        "Selling a seat once and the six-seat limit both read seats, so [[performance|Performance]] becomes the root of an aggregate holding every [[seat|seat]] of one performance. The only way to change a seat is to ask the performance to hold seats for an order. It checks that each seat is free and that the order stays within six, then marks the seats with the order.",
        "The [[perf-repo|repository]] loads the performance with its seats and saves it in one transaction. The save succeeds only if the performance's version number is still the one it loaded (optimistic concurrency), so whatever the root checked still holds at commit.",
      ],
    },
    {
      id: "entities-values",
      title: "Entities and value objects",
      variant: "big",
      focus: ["seat", "seatid", "money"],
      body: [
        "An entity has an identity that survives changes. Every root is one, and so is a [[seat|Seat]], which stays the same seat whether it is free, held or sold; two seats are equal only if their ids are. A value object has no identity and never changes once created. Two [[seatid|seat ids]] that name the same seat, or two [[money|Money]] values with the same amount and currency, are interchangeable.",
        "Value objects carry their own small rules. A seat id is checked once, when it is made from text, and a seat the hall does not have is rejected there, so the rest of the model never handles seat names as plain text. Money keeps the amount and currency together. Because both are immutable, the root can hand them out without exposing its state.",
      ],
    },
    {
      id: "contention",
      title: "Contention",
      variant: "big",
      focus: ["performance", "perf-repo"],
      play: "pair",
      body: [
        "Every purchase for a performance saves the same aggregate. Two buyers who want different seats load the same version, and only the first save succeeds. The second gets a version conflict, reloads the performance and repeats its work.",
        "Each attempt also loads every seat of the performance to change one or two. With a few buyers an evening that is cheap, but when a popular performance goes on sale, most saves fail and retry, and each retry reloads the same rows. Locking the performance row instead of checking a version turns retries into waiting, but buyers still go through one at a time.",
      ],
    },
    {
      id: "small-aggregates",
      title: "Small aggregates",
      variant: "small",
      focus: ["order-agg", "hold-agg"],
      play: "same",
      body: [
        "Vaughn Vernon advises making each aggregate as small as its rules allow. Selling a seat once needs only that seat, so a [[hold|Seat hold]] becomes an aggregate of its own, one per seat and performance. The six-seat limit needs only the order, so it stays in [[order|Order]].",
        "Orders for different seats save different holds, so they never conflict. Two orders for the same seat both load the same version of its hold. The first save wins; the second reloads, finds the seat held and is refused.",
      ],
    },
    {
      id: "repositories",
      title: "One repository per aggregate",
      variant: "small",
      focus: ["order-repo", "hold-repo"],
      body: [
        "There is one repository per root. [[order-repo|Orders]] loads and saves a whole order with its seats and total, and seat ids and Money have none, because code reaches them only through an order.",
        "The save updates the order's row only if its version is still the one that was loaded. When no row is updated, another save came first, and the repository reports a conflict that the caller can retry or return to the buyer.",
      ],
    },
    {
      id: "by-id",
      title: "References by id",
      variant: "small",
      focus: ["seatid", "order", "hold"],
      body: [
        "[[order|Order]] keeps its seats as [[seatid|seat ids]] and a [[hold|Seat hold]] keeps the order's id, so neither has an object reference to the other.",
        "With an object reference, code could load an order, follow it to a hold and change both, which puts two aggregates in one transaction without anyone deciding to. With ids, reaching another aggregate takes a call to its repository, which shows up in review. An order also loads without its holds, and either aggregate can move to another table or service.",
      ],
      snippet: {
        lang: "ts",
        code: `class Order {
  readonly id: OrderId;
  private seats: SeatId[];
  private total: Money;
}

class SeatHold {
  readonly seat: SeatId;
  private order: OrderId | null;
}`,
      },
    },
    {
      id: "across",
      title: "Rules across aggregates",
      variant: "small",
      focus: ["job", "order", "hold", "e-order-job", "c-job-order", "e-order-hold"],
      play: "expire",
      body: [
        "The ten-minute rule changes an order and its holds, separate aggregates, so no single transaction can keep it. It is kept with domain events, records the model raises when something has happened. Placing an order raises an order-placed event, and [[job|the expiry process]] records a payment deadline. At the deadline it expires the order, which raises an order-expired event, and a handler releases each [[hold|hold]] in its own transaction.",
        "For a few seconds the order is expired while its seats are still held, so nobody can buy them. The rule is eventually consistent, meaning it holds once the handlers have run. A purchase has the opposite gap, because holds are saved before the order. A crash between the two leaves holds for an order that does not exist, and an expiry time on each hold would release them.",
      ],
    },
    {
      id: "choosing-boundary",
      title: "Choosing a boundary",
      variant: "small",
      focus: ["order-agg", "hold-agg"],
      body: [
        "The question for each rule is whether it must hold at every commit or may hold a moment later. Selling a seat twice means refunding one of the buyers, so that rule needs one transaction, and the objects it reads belong in one aggregate. Releasing a seat a few seconds after the ten minutes harms nobody, so the expiry rule can cross a boundary.",
        "When a rule seems to need two aggregates in one transaction, I ask the people who own it what a short delay would cost; if the answer is real money or a broken promise to a customer, the objects belong in one aggregate.",
      ],
    },
    {
      id: "unique-index",
      title: "Order and a unique index",
      variant: "pragmatic",
      focus: ["order", "order-repo", "db"],
      play: "same",
      body: [
        "A common design keeps one aggregate, [[order|Order]], which owns the six-seat limit and the expiry. Selling a seat once is left to the [[db|database]]: each seat in an order is a row in its own table, with a unique index on performance and seat.",
        "Two orders for the same seat both pass their own checks. The second order's insert violates the index, its transaction rolls back, and the [[order-repo|repository]] turns that error into a seat-taken result that the API returns as 409. Expiring an order deletes its seat rows in the same transaction, so the seats are free at once.",
      ],
      snippet: {
        lang: "sql",
        code: `CREATE UNIQUE INDEX ux_order_seats
  ON order_seats (performance_id, seat_id);`,
      },
    },
    {
      id: "index-cost",
      title: "What the index costs",
      variant: "pragmatic",
      focus: ["db", "order-repo"],
      body: [
        "The domain model no longer holds the sell-once rule, so tests with an in-memory repository can sell a seat twice, and only tests against a real database cover it. The repository has to recognise one constraint by name and map it, and keeping old seat rows for history means the index needs a filter on active rows.",
        "A rule such as not leaving a single empty seat between two sold ones has no index that enforces it, and it pushes the design back toward a Performance aggregate. Moving seats to a store without unique indexes loses the rule. For a ticketing system on one relational database I would still pick this variant, and note in the code that the rule lives in the schema.",
      ],
    },
    {
      id: "not-worth-it",
      title: "When aggregates are not worth it",
      variant: "script",
      focus: ["api", "db"],
      body: [
        "Much of a system has no rule that spans objects or that concurrent writers can break. Editing a venue's address, the list of performances or a price table is create, read, update and delete with validation, and wrapping it in aggregates and repositories adds mapping code without protecting anything.",
        "I use aggregates where two writers can break a rule, as with seats, and plain scripts everywhere else in the same service. Reads need no aggregate because they change nothing, so a seat map is a query over the tables.",
      ],
    },
  ],
  compare: {
    title: "Side by side",
    rows: [
      {
        label: "Selling a seat once relies on",
        values: { script: "A row lock and a check in each script", big: "Performance, with a version on save", small: "The seat's own hold", pragmatic: "A unique index on performance and seat" },
      },
      {
        label: "Six-seat limit lives in",
        values: { script: "Every script that adds seats", big: "Performance", small: "Order", pragmatic: "Order" },
      },
      {
        label: "Buyers of different seats",
        values: { script: "Do not wait for each other", big: "Conflict, and one retries", small: "Do not conflict", pragmatic: "Do not conflict" },
      },
      {
        label: "One purchase loads",
        values: { script: "The requested seat rows", big: "The performance and all its seats", small: "One hold per seat", pragmatic: "Nothing; it inserts the order" },
      },
      {
        label: "Hold expiry",
        values: { script: "One SQL statement", big: "A method on Performance", small: "Events, seats free a moment later", pragmatic: "Order expires, seat rows deleted with it" },
      },
      {
        label: "Fits",
        values: { script: "Few rules, few writers", big: "Small venues, rules across many seats", small: "Busy on-sales where buyers must not queue", pragmatic: "Most systems on one relational database" },
      },
    ],
  },
  related: [
    { label: "Bounded contexts", href: "/blueprints/bounded-contexts/" },
    { label: "Layered architecture", href: "/blueprints/layered-architecture/" },
  ],
};
