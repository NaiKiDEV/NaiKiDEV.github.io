import type { Blueprint } from "../kit/types";
import * as at from "./layout";

const domain = { x: 0, y: 73, w: 230, h: 515 };
const aggregate = { x: 4, y: 170, w: 222, h: 407 };
const infra = { x: 234, y: 73, w: 486, h: 515, label: "end" as const };
const regions = { domain, "order-agg": aggregate, infra };

const shared = {
  client: at.client,
  psp: at.psp,
  api: at.api,
  order: at.order,
  ticket: at.ticket,
  seatid: at.seatid,
  money: at.money,
  fee: at.fee,
  performance: at.performance,
  port: at.port,
};

const entry = ["c-client-api", "c-psp-api", "c-api-order", "c-api-port", "c-port-repo", "d-api-port", "d-repo-port"];

export const blueprint: Blueprint = {
  slug: "persisting-aggregates",
  title: "Persisting aggregates",
  summary: "How an aggregate's entities and value objects are stored as rows or as one document, and how much the storage shapes the domain classes.",
  topics: ["domain", "structure"],
  order: 7,
  size: { w: 720, h: 590 },
  intro: [
    "Persisting an aggregate means writing its root, its child entities and its value objects to a database in one transaction, and rebuilding the same objects on the next load. With dependencies pointing inward, the domain classes cannot reference the database, yet the tables need things the domain model does not have: a key on every row, a column per stored value, the owner's id on each child row and a version for detecting concurrent writes. The variants differ in where that gap is closed: in the domain classes, mapped by an object-relational mapper (ORM), in separate row classes with a mapper between them, or in one document per aggregate.",
    "The example is an order in a ticketing service, with a priced ticket per seat and a booking fee per ticket.",
  ],
  pieces: [
    { id: "client", label: "Box office app", shape: "actor", sheet: true },
    { id: "psp", label: "Payment provider", shape: "external", sheet: true },
    { id: "api", label: "Tickets API", sheet: true },
    { id: "order", label: "Order", shape: "core", sheet: true },
    { id: "ticket", label: "Ticket", sheet: true },
    { id: "seatid", label: "SeatId", sheet: true },
    { id: "money", label: "Money", sheet: true },
    { id: "fee", label: "Fee", sheet: true },
    { id: "performance", label: "Performance", shape: "core", sheet: true },
    { id: "port", label: "Orders", shape: "port", sheet: true },
    { id: "repo", label: "SQL orders", sheet: true },
    { id: "mapping", label: "Mapping", sheet: true },
    { id: "tracker", label: "ORM", sheet: true },
    { id: "rows", label: "Row classes", sheet: true },
    { id: "mapper", label: "Mapper", sheet: true },
    { id: "t-orders", label: "orders", sheet: true },
    { id: "t-tickets", label: "tickets", sheet: true },
    { id: "t-fees", label: "fees", sheet: true },
  ],
  regions: [
    { id: "domain", label: "Domain" },
    { id: "order-agg", label: "Order aggregate" },
    { id: "infra", label: "Infrastructure" },
  ],
  arrows: [
    { id: "c-client-api", from: "client", to: "api", kind: "call", route: { out: "right", in: "left" } },
    { id: "c-psp-api", from: "psp", to: "api", kind: "call", route: { out: "left", in: "right" } },
    { id: "c-api-order", from: "api", to: "order", kind: "call", route: { out: "bottom", in: "top", outAt: 0.1, inAt: 0.5, mid: 0.07 } },
    { id: "c-api-port", from: "api", to: "port", kind: "call", route: { out: "bottom", in: "top", outAt: 0.22, inAt: 0.5, mid: 0.72 } },
    { id: "c-port-repo", from: "port", to: "repo", kind: "call", route: { out: "right", in: "left", inAt: 0.38 } },

    { id: "c-repo-tracker", from: "repo", to: "tracker", kind: "call", route: { out: "bottom", in: "top" } },
    { id: "c-tracker-orders", from: "tracker", to: "t-orders", kind: "call", route: { out: "right", in: "left", outAt: 0.045, inAt: 0.12 } },
    { id: "c-tracker-tickets", from: "tracker", to: "t-tickets", kind: "call", route: { out: "right", in: "left", outAt: 0.532, inAt: 0.21 } },
    { id: "c-tracker-fees", from: "tracker", to: "t-fees", kind: "call", route: { out: "right", in: "left", outAt: 0.78, inAt: 0.18 } },

    { id: "c-repo-mapper", from: "repo", to: "mapper", kind: "call", route: { out: "bottom", in: "top", outAt: 0.08, inAt: 0.5 } },
    { id: "c-repo-orders", from: "repo", to: "t-orders", kind: "call", route: { out: "bottom", in: "left", outAt: 0.492, inAt: 0.12 } },
    { id: "c-repo-tickets", from: "repo", to: "t-tickets", kind: "call", route: { out: "bottom", in: "left", outAt: 0.492, inAt: 0.21 } },
    { id: "c-repo-fees", from: "repo", to: "t-fees", kind: "call", route: { out: "bottom", in: "left", outAt: 0.492, inAt: 0.18 } },

    { id: "d-api-port", from: "api", to: "port", kind: "depends", route: { out: "bottom", in: "top", outAt: 0.1, inAt: 0.5, mid: 0.5 } },
    { id: "d-repo-port", from: "repo", to: "port", kind: "depends", route: { out: "left", in: "right", outAt: 0.38, inAt: 0.5 } },
    { id: "d-repo-tracker", from: "repo", to: "tracker", kind: "depends", route: { out: "bottom", in: "top", outAt: 0.7, inAt: 0.7 } },
    { id: "d-tracker-mapping", from: "tracker", to: "mapping", kind: "depends", route: { out: "right", in: "left", outAt: 0.045, inAt: 0.7 } },
    { id: "d-mapping-order", from: "mapping", to: "order", kind: "depends", route: { out: "bottom", in: "right", outAt: 0.1, inAt: 0.09 } },
    { id: "d-mapping-orders", from: "mapping", to: "t-orders", kind: "depends", route: { out: "bottom", in: "top", outAt: 0.6, inAt: 0.6 } },
    { id: "d-repo-mapper", from: "repo", to: "mapper", kind: "depends", route: { out: "bottom", in: "top", outAt: 0.08, inAt: 0.5 } },
    { id: "d-mapper-order", from: "mapper", to: "order", kind: "depends", route: { out: "left", in: "right", outAt: 0.12, inAt: 0.175 } },
    { id: "d-mapper-rows", from: "mapper", to: "rows", kind: "depends", route: { out: "right", in: "left", outAt: 0.12, inAt: 0.12 } },
    { id: "d-rows-orders", from: "rows", to: "t-orders", kind: "depends", route: { out: "right", in: "left", outAt: 0.12, inAt: 0.32 } },
    { id: "d-rows-tickets", from: "rows", to: "t-tickets", kind: "depends", route: { out: "right", in: "left", outAt: 0.532, inAt: 0.21 } },
    { id: "d-rows-fees", from: "rows", to: "t-fees", kind: "depends", route: { out: "right", in: "left", outAt: 0.78, inAt: 0.18 } },
    { id: "d-mapper-document", from: "mapper", to: "t-orders", kind: "depends", route: { out: "right", in: "left", outAt: 0.12, inAt: 0.12 } },
  ],
  variants: [
    {
      id: "mapped",
      label: "Mapped directly",
      pieces: { ...shared, repo: at.repo, mapping: at.mapping, tracker: at.tracker, "t-orders": at.orders, "t-tickets": at.tickets, "t-fees": at.fees },
      regions,
      arrows: [...entry, "c-repo-tracker", "c-tracker-orders", "c-tracker-tickets", "c-tracker-fees", "d-repo-tracker", "d-tracker-mapping", "d-mapping-order", "d-mapping-orders"],
    },
    {
      id: "records",
      label: "Persistence model",
      pieces: { ...shared, repo: at.repoWide, mapper: at.mapper, rows: at.rows, "t-orders": at.orders, "t-tickets": at.tickets, "t-fees": at.fees },
      regions,
      arrows: [...entry, "c-repo-mapper", "c-repo-orders", "c-repo-tickets", "c-repo-fees", "d-repo-mapper", "d-mapper-order", "d-mapper-rows", "d-rows-orders", "d-rows-tickets", "d-rows-fees"],
    },
    {
      id: "document",
      label: "Document",
      pieces: { ...shared, repo: at.repoWide, mapper: at.serializer, "t-orders": at.documents },
      regions,
      labels: { mapper: "Serializer" },
      arrows: [...entry, "c-repo-mapper", "c-repo-orders", "d-repo-mapper", "d-mapper-order", "d-mapper-document"],
      routes: {
        "c-repo-orders": { out: "bottom", in: "top", outAt: 0.634, inAt: 0.5 },
        "c-repo-mapper": { out: "bottom", in: "top", outAt: 0.1088, inAt: 0.5 },
        "d-repo-mapper": { out: "bottom", in: "top", outAt: 0.1088, inAt: 0.5 },
      },
    },
  ],
  scenarios: [
    { id: "save", label: "Place", tone: "write" },
    { id: "load", label: "Load", tone: "read" },
    { id: "concession", label: "Concession", tone: "write" },
    { id: "remove", label: "Remove", tone: "write" },
    { id: "race", label: "Two saves", tone: "write" },
    { id: "damaged", label: "Bad row", tone: "read" },
  ],
  sections: [
    {
      id: "objects-and-rows",
      title: "Objects and rows",
      variant: "mapped",
      focus: ["order-agg", "t-orders", "t-tickets", "t-fees"],
      play: "save",
      body: [
        "An [[order|Order]] is a small tree. The root holds [[ticket|tickets]], each with a [[seatid|SeatId]] and a [[money|Money]] price, and a list of [[fee|fees]]. A relational database stores the same order as flat rows in three tables, [[t-orders|orders]], [[t-tickets|tickets]] and [[t-fees|fees]], where every row needs a key and each child row carries the order's id.",
        "The domain declares a repository, [[port|Orders]], that loads and saves whole orders, and [[repo|SQL orders]] in the infrastructure layer implements it, so only infrastructure code knows about tables. A save writes the order row and its child rows in one transaction, so no other reader sees an order without its tickets.",
      ],
    },
    {
      id: "mapped-directly",
      title: "Mapping the domain classes",
      variant: "mapped",
      lens: "depends",
      focus: ["mapping", "tracker", "order-agg"],
      body: [
        "An ORM can map the domain classes themselves. [[mapping|The mapping]] lives in configuration in the infrastructure layer, so Order carries no database attributes and no reference to the ORM, and the dependency still points inward. Money becomes two columns on its owner's row, SeatId is converted to and from text, and the fees get a table of their own.",
        "[[tracker|The ORM]] remembers the state of every object it loads and on save writes only the rows that differ from it, so the repository is a few lines and there is no second set of classes to keep in line with the first.",
      ],
    },
    {
      id: "what-the-orm-asks",
      title: "What the ORM asks of the domain",
      variant: "mapped",
      focus: ["order", "ticket", "tracker"],
      play: "damaged",
      body: [
        "To build an object from rows, most ORMs create it without calling its factory and then set its fields one by one. Order needs a constructor the ORM can call, often a protected one without parameters, and the rules in the factory never run, so an order whose total no longer matches its tickets loads without complaint. The ORM also wants a version property on the root, a key on every child, collections of a type it can track, and for lazy loading, members it can override.",
        "Newer ORMs can work with private fields and private constructors, which shrinks the leak to a constructor and a property. The model can still only take shapes the ORM can map, so turning a list into a dictionary or nesting one value object inside another depends on what the ORM supports.",
      ],
    },
    {
      id: "persistence-model",
      title: "A separate persistence model",
      variant: "records",
      focus: ["rows", "mapper", "repo"],
      play: "save",
      body: [
        "A persistence model keeps the domain classes free of the database. [[rows|Row classes]] in the infrastructure layer mirror the tables, one class per table, with plain fields and no rules. [[repo|SQL orders]] reads and writes rows, and [[mapper|the mapper]] turns Order into rows on save and builds Order from rows on load, through the same factory the rest of the code uses.",
        "The domain can then use private fields, constructors that check their arguments and whatever shape suits its rules. The cost is a second set of classes with nearly the same fields, and mapping code in both directions. A new field on Ticket touches the domain class, the row class, the mapper and the schema, and a field the mapper forgets is silently not saved, so the mapping needs tests that save a full order, load it and compare.",
      ],
    },
    {
      id: "identity",
      title: "Identity and typed ids",
      variant: "records",
      focus: ["order", "ticket", "seatid"],
      play: "load",
      body: [
        "An entity keeps its identity while its fields change, and two entities with equal fields are still two entities. In tables that identity becomes the key: an order's id keys its row, and a [[ticket|ticket]], whose number is unique only within its order, is keyed by the order id and the number together. A value object has no identity and equals any other with the same fields, so a [[seatid|SeatId]] or a [[money|Money]] price gets no key of its own.",
        "Strongly typed ids such as SeatId exist only in the domain. The database stores the seat as plain text, and the mapper or an ORM converter writes the plain value on save and parses it back on load. Parsing also catches damaged data, because SeatId rejects a seat the hall does not have, so a damaged seat column fails the load.",
      ],
    },
    {
      id: "values-as-columns",
      title: "Value objects as columns",
      variant: "records",
      focus: ["money", "ticket", "t-tickets"],
      play: "concession",
      body: [
        "A value object with a fixed set of fields is stored in its owner's row, one column per field. A ticket's [[money|Money]] price becomes an amount column and a currency column on the [[t-tickets|tickets]] row, and the order's total becomes two columns on the orders row. A table of its own would need a key, and a value has none to give it.",
        "Value objects are immutable, so a change replaces the whole value. A concession replaces a ticket's Money with a lower one, and the save overwrites both price columns of its row. The ticket is still the same entity, so its row and key stay and the change is an update of one row.",
      ],
      snippet: {
        lang: "ts",
        code: `class Ticket {
  readonly number: number;
  readonly seat: SeatId;
  private price: Money;
}

interface TicketRow {
  order_id: number;
  number: number;
  seat: string;
  price_amount: string;
  price_currency: string;
}`,
      },
    },
    {
      id: "lists-of-values",
      title: "Lists of value objects",
      variant: "records",
      focus: ["fee", "t-fees"],
      play: "save",
      body: [
        "A list of value objects cannot go into the owner's row, so the [[fee|fees]] get a [[t-fees|table]] of their own, and every row there needs a primary key although a fee has no identity. A key made of the order id and all of the fee's fields fails on an order with two equal booking fees, because both belong in the list and would need the same key. It also fails when a field may be empty, since key columns cannot hold null, and when the value nests a list of its own, which has no column to put in a key. A value with many fields makes the key as wide as the row.",
        "The usual key is the order id plus the item's position in the list, which also keeps the list's order. A surrogate key generated by the database works as well, but the fee objects do not carry it, so a save cannot match a fee to its old row. A third option stores the whole list as JSON in one column of the owner's row, which removes the key and makes the fees harder to query.",
      ],
    },
    {
      id: "replacing-values",
      title: "Replacing a list of values",
      variant: "records",
      focus: ["fee", "t-fees", "mapper"],
      play: "remove",
      body: [
        "Because a fee has no identity, the save can tell that the list differs but not which fee changed. Removing a seat takes one of two equal booking fees off the order, and there is no answer to which one went. The save replaces the list instead: it deletes the order's fee rows and inserts the current fees with fresh positions, in the same transaction as the rest.",
        "Rewriting a short list to remove one item is cheap, and a list with hundreds of items that change one at a time usually means the items have an identity and should be entities. Comparing by value also lets the save skip the table when nothing changed, so a concession leaves the fee rows untouched.",
      ],
    },
    {
      id: "child-entities",
      title: "Child entities and orphans",
      variant: "mapped",
      focus: ["ticket", "t-tickets", "tracker"],
      play: "remove",
      body: [
        "Child entities have keys, so their rows are inserted, updated and deleted one at a time. Removing a seat drops its ticket from the order's list in memory, and nothing in that list points at the table. A row left behind is an orphan: the next load would find the ticket again, next to a total that no longer counts it.",
        "Whether an ORM deletes such an orphan row depends on how the relationship is configured. Mapped as owned by the order, or as required, the row is deleted, which is right here because a ticket cannot exist outside its order. Mapped as optional, the ORM clears the row's order id instead, and some ORMs do nothing until orphan removal is switched on. A separate mapper compares the ticket numbers it loaded with those it saves and deletes the missing ones.",
      ],
    },
    {
      id: "version",
      title: "One version for the aggregate",
      variant: "records",
      focus: ["t-orders", "repo", "psp", "client"],
      play: "race",
      body: [
        "The orders row holds one version number for the whole aggregate, and every save updates that row only if the version is still the one it loaded, incrementing it as it does. If a seat removal and a payment for the full total load the same version and the removal commits first, the payment's update matches no row and its transaction rolls back. Loaded again, the order has a lower total that the payment no longer matches.",
        "This works only if every save bumps the root's version, including a save that changes nothing but a ticket row, and if all rows of one save commit in one transaction. Without both, two saves that change different tickets succeed side by side, each against a total read before the other wrote. An ORM checks the version only on rows it updates, so a save that touches only child rows needs the root marked as changed.",
      ],
    },
    {
      id: "loading",
      title: "Loading the whole aggregate",
      variant: "records",
      focus: ["repo", "t-orders", "t-tickets", "t-fees", "performance"],
      play: "load",
      body: [
        "A load reads the root, every ticket and every fee, and the mapper builds Order through its factory, which checks the rules: at most six tickets, no seat twice, and a total equal to the tickets and fees added up. A row edited by hand or a faulty migration then fails at the load instead of producing a wrong invoice later. Practice varies; some code skips the checks because the data was valid when it was written. I keep them, because they cost little next to the queries.",
        "Lazy loading, where the tickets are fetched the first time code touches them, does not fit an aggregate. The rules need every ticket anyway, and a lazy query runs later, after other transactions may have changed the rows, so the tickets can belong to a newer version than the root. Loading also stops at the aggregate's edge. The order stores its [[performance|Performance]] as an id, never as a Performance object that a load would have to fetch and a save could write along with the order.",
      ],
    },
    {
      id: "document",
      title: "The aggregate as a document",
      variant: "document",
      focus: ["mapper", "t-orders"],
      play: "save",
      body: [
        "An aggregate can also be stored as one document, here JSON in a column of the [[t-orders|orders]] table, keyed by the order id with a version column beside it. [[mapper|The serializer]] turns Order into JSON and back, and the load still builds Order through its factory, so the rules run.",
        "The aggregate boundary becomes the storage boundary. Tickets and fees need no tables, no keys and no orphan handling, because a ticket removed from Order is absent from the next document. Every save is one conditional update of one row, so the version check and the transaction are the same statement.",
      ],
      snippet: {
        lang: "json",
        code: `{
  "id": 1041,
  "performance": 12,
  "status": "awaiting payment",
  "total": { "amount": "95.00", "currency": "EUR" },
  "tickets": [
    { "number": 1, "seat": "B7",
      "price": { "amount": "45.00", "currency": "EUR" } },
    { "number": 2, "seat": "B8",
      "price": { "amount": "45.00", "currency": "EUR" } }
  ],
  "fees": [
    { "name": "booking fee",
      "price": { "amount": "2.50", "currency": "EUR" } },
    { "name": "booking fee",
      "price": { "amount": "2.50", "currency": "EUR" } }
  ]
}`,
      },
    },
    {
      id: "document-costs",
      title: "What the document costs",
      variant: "document",
      focus: ["t-orders", "mapper"],
      play: "concession",
      body: [
        "The database sees less inside a document than across columns. Finding every order that holds a given seat needs a JSON path query and an index on that path, and a rule across documents, such as a seat sold once per performance, cannot be a unique constraint, so it needs a separate table or a place in the domain. Every save also rewrites the whole document, so a concession that changes one price writes every ticket and fee again.",
        "Old documents keep the shape they were written in. Renaming a field or nesting a new value object means rewriting every stored order in a migration, or reading both shapes, usually with a schema number in each document and code that upgrades old ones on load. Serialising the domain classes as they are would make every rename in the domain a change to the stored format, so the serializer maps to document types of its own, which brings back part of the mapping code of a persistence model.",
      ],
    },
    {
      id: "choosing",
      title: "Choosing between them",
      variant: "records",
      focus: [],
      body: [
        "I map the domain classes directly when the ORM handles private fields, converters for typed ids and value objects as columns, because the remaining leak is then a constructor and a version property. When the tables must keep a shape the domain should not have, such as a schema that reporting queries depend on, I use a separate persistence model and accept the mapper.",
        "A document suits aggregates that are always loaded and saved whole and are not searched by their contents, such as a basket or a saved configuration. Orders in a ticketing service are searched by seat and performance, so I keep them in tables.",
      ],
    },
  ],
  compare: {
    title: "Side by side",
    rows: [
      {
        label: "Domain classes",
        values: { mapped: "Shaped in part by the ORM", records: "Free of persistence", document: "Free, with document types of their own" },
      },
      {
        label: "Mapping code",
        values: { mapped: "Configuration only", records: "Row classes and a mapper both ways", document: "Document types and a serializer" },
      },
      {
        label: "Rules on load",
        values: { mapped: "Not run, fields are set directly", records: "Run by the factory", document: "Run by the factory" },
      },
      {
        label: "Finding what changed",
        values: { mapped: "ORM compares with the loaded state", records: "Mapper compares with the loaded rows", document: "Not needed, one row is rewritten" },
      },
      {
        label: "A removed ticket",
        values: { mapped: "Deleted if the relationship is owned", records: "Deleted by number", document: "Absent from the next document" },
      },
      {
        label: "A list of value objects",
        values: { mapped: "Rows updated by position", records: "Rows replaced when the list differs", document: "Part of the document" },
      },
      {
        label: "Querying inside an order",
        values: { mapped: "Plain SQL", records: "Plain SQL", document: "JSON paths and indexes on them" },
      },
      {
        label: "Changing the shape",
        values: { mapped: "Mapping change and migration", records: "Row class, mapper and migration", document: "Rewrite old documents or upgrade on load" },
      },
      {
        label: "Fits",
        values: { mapped: "ORMs that handle private state and values", records: "Tables shaped for other readers", document: "Aggregates loaded whole and not searched" },
      },
    ],
  },
  related: [
    { label: "Aggregates", href: "/blueprints/aggregates/" },
    { label: "Layered architecture", href: "/blueprints/layered-architecture/" },
    { label: "Event sourcing", href: "/blueprints/event-sourcing/" },
  ],
};
