import type { Blueprint } from "../kit/types";
import { arrows, pieces, regions, variants } from "./layout";

export const blueprint: Blueprint = {
  slug: "layered-architecture",
  title: "Layered architecture",
  summary: "How a backend is split into layers, and which way the dependencies between them point.",
  topics: ["structure", "domain"],
  order: 1,
  size: { w: 720, h: 570 },
  intro: [
    "Layered architecture groups code by responsibility and restricts how the groups depend on each other. The common variants differ in two rules: which layer may call which at runtime, and which layer may reference which in code. Vertical slices, the main alternative, group code by feature instead.",
    "The examples use a ticket-sales service with two operations: buying a seat, which has rules, and reading the seat map, which has none.",
  ],
  pieces,
  regions,
  arrows,
  variants,
  scenarios: [
    { id: "buy", label: "Buy a seat", tone: "write" },
    { id: "taken", label: "Buy a sold seat", tone: "fail" },
    { id: "map", label: "Open the seat map", tone: "read" },
  ],
  sections: [
    {
      id: "strict-layers",
      title: "Three layers",
      variant: "strict",
      lens: "calls",
      focus: ["presentation", "business", "data"],
      play: "buy",
      body: [
        "The classic split has three layers. [[presentation|Presentation]] handles HTTP: routing, parsing requests and turning errors into status codes. [[business|Business]] holds the use cases and the rules. [[data|Data access]] reads and writes the database and calls other systems.",
        "In the strict form a layer may only call the layer directly beneath it. Presentation never touches data access, so changes there reach it only through the business layer.",
      ],
    },
    {
      id: "what-each-owns",
      title: "What belongs where",
      variant: "strict",
      focus: ["api", "booking", "order", "orders-dal"],
      play: "taken",
      body: [
        "[[api|Tickets API]] validates the shape of a request and returns 400 when it is wrong. Whether a seat can be sold is not its concern. [[booking|Booking service]] runs the purchase: load the seat, ask [[order|Order]] whether it can be sold, charge the card, save the order.",
        "[[orders-dal|Orders data access]] owns the SQL. It loads seats and saves orders without knowing why. The seat rule lives only in the business layer, so that is where a double sale gets fixed.",
      ],
    },
    {
      id: "skipping",
      title: "Relaxed layers",
      variant: "relaxed",
      lens: "calls",
      focus: ["c-api-orders", "api", "orders-dal"],
      play: "map",
      body: [
        "Strict layering produces pass-through code. A read with no rules, such as the seat map, still goes through a business-layer method that forwards the call to data access and returns the result unchanged.",
        "Relaxed layering lets a layer call any layer below it, so [[c-api-orders|Tickets API reads seats from data access directly]]. The cost is two paths to the same tables, and every new endpoint needs a decision about which one it takes. A common limit is to allow skips only for reads, which have no rules to bypass.",
      ],
    },
    {
      id: "which-way",
      title: "Dependencies follow the calls",
      variant: "strict",
      lens: "depends",
      focus: ["d-booking-orders", "d-booking-pay", "booking"],
      body: [
        "In strict and relaxed layers the references in code point the same way as the calls. [[d-booking-orders,d-booking-pay|Booking service references Orders data access and the payment client]] by their concrete types.",
        "A purchase then cannot be tested without a database or fakes of those concrete classes, and replacing the payment provider means editing the business layer.",
      ],
    },
    {
      id: "turned-inward",
      title: "Dependency inversion",
      variant: "inverted",
      lens: "depends",
      focus: ["orders-port", "pay-port", "d-orders-oport", "d-pay-pport"],
      body: [
        "Onion, clean and hexagonal architecture name different layers but share one rule: references in code point inward, toward the domain. The [[domain|domain]] sits at the centre and references nothing. The [[app|application]] layer declares what it needs from outside as interfaces, called ports, here [[orders-port|Orders]] and [[pay-port|Payments]].",
        "[[infra|Infrastructure]] holds the adapters that implement the ports. [[orders-dal|SQL orders]] references the Orders port, and nothing in the application references SQL orders.",
      ],
      snippet: {
        lang: "ts",
        code: `export interface Orders {
  seat(id: SeatId): Promise<Seat>;
  save(order: Order): Promise<void>;
}

export class SqlOrders implements Orders {
  constructor(private readonly db: Database) {}
  async seat(id: SeatId) { /* SELECT ... */ }
  async save(order: Order) { /* INSERT ... */ }
}`,
      },
    },
    {
      id: "calls-still-go-out",
      title: "Calls and references",
      variant: "inverted",
      lens: "calls",
      focus: ["booking", "orders-port", "orders-dal", "db"],
      play: "buy",
      body: [
        "At runtime the use case calls the Orders port, and the object behind it is SQL orders, passed in at startup, so the calls take the same path as in strict layers while the references point the other way.",
        "In tests the use case gets an in-memory Orders and a fake Payments, so a whole purchase runs without a database or a payment provider.",
      ],
    },
    {
      id: "cost-of-ports",
      title: "The cost of ports",
      variant: "inverted",
      focus: ["orders-port", "pay-port"],
      body: [
        "Each port adds an interface, an adapter, a registration at startup and usually a mapping between database rows and domain objects. In a service that mostly turns rows into JSON, there are no rules for that work to protect.",
        "I add a port when I can name the reason: a rule worth testing on its own, an outside service likely to be replaced, or a second implementation that already exists.",
      ],
    },
    {
      id: "slices",
      title: "Vertical slices",
      variant: "slices",
      lens: "calls",
      focus: ["slice-map", "slice-buy", "slice-refund"],
      play: "map",
      body: [
        "Vertical slices organise code by feature instead of by layer. [[slice-buy|Buying a seat]], [[slice-map|the seat map]] and [[slice-refund|refunds]] each keep their handler, data access and anything only they use in one folder, so a new feature is a new folder.",
        "[[map|The seat map]] queries the database directly, while [[booking|buying]] goes through the shared [[order|Order]] model because the seat rules live there. A rule that two slices both need moves into the shared domain.",
      ],
    },
    {
      id: "choosing",
      title: "Choosing between them",
      variant: "inverted",
      lens: "depends",
      focus: [],
      body: [
        "For a small service with few rules, relaxed layers are enough. When the rules matter and change often, I invert the dependencies around the domain and let reads bypass the ports.",
        "Slices are a separate choice: grouping by feature sets the folder structure, dependency inversion sets the direction of references, and a codebase can use both.",
      ],
    },
  ],
  compare: {
    title: "Side by side",
    rows: [
      {
        label: "Use cases depend on",
        values: { strict: "Data access", relaxed: "Data access", inverted: "Nothing in infrastructure", slices: "Whatever each slice uses" },
      },
      {
        label: "A read with no rules",
        values: { strict: "Walks through every layer", relaxed: "Skips to data access", inverted: "Port and adapter, or a direct query", slices: "A query in its own slice" },
      },
      {
        label: "Test a purchase without a database",
        values: { strict: "Needs fakes of concrete classes", relaxed: "Needs fakes of concrete classes", inverted: "Hand in fakes for the ports", slices: "Only the part in the domain" },
      },
      {
        label: "A new feature touches",
        values: { strict: "One file per layer", relaxed: "One file per layer, fewer for reads", inverted: "Use case, maybe a port and adapter", slices: "One folder" },
      },
      {
        label: "Fits",
        values: { strict: "One path for every request", relaxed: "Read-heavy services", inverted: "Rules that change and need tests", slices: "Many features with different shapes" },
      },
    ],
  },
  related: [{ label: "Layered frontend lesson", href: "/patterns/layered-frontend/" }],
};
