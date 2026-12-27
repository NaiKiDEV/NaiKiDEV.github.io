import type { Blueprint, Box, RegionPlace } from "../kit/types";

const client: Box = { x: 0, y: 0, w: 412, h: 90 };
const api: Box = { x: 478, y: 28, w: 134, h: 34 };
const cmd: Box = { x: 8, y: 124, w: 136, h: 34 };
const order: Box = { x: 8, y: 192, w: 136, h: 34 };
const repo: Box = { x: 178, y: 124, w: 164, h: 102 };
const query: Box = { x: 378, y: 124, w: 334, h: 102 };
const oneDatabase: Box = { x: 0, y: 306, w: 720, h: 240 };

const side = (x: number, h: number): RegionPlace => ({ x, y: 100, w: 350, h });
const store = (x: number, y: number, h: number): Box => ({ x, y, w: 334, h });

const handlers = { client, api, cmd, order, repo, query };
const lagging = { ...handlers, db: store(8, 260, 148), readdb: store(378, 260, 148), projector: { x: 0, y: 444, w: 720, h: 102 } };

export const blueprint: Blueprint = {
  slug: "cqrs",
  title: "CQRS",
  summary: "Separate models for changing state and for reading it, from split handlers on one database to an event-sourced write side.",
  topics: ["structure", "domain"],
  order: 2,
  size: { w: 720, h: 546 },
  intro: [
    "CQRS (command query responsibility segregation) uses one model to change state and a different model to read it. Commands go through the domain model that enforces the rules, and queries read a read model, data kept in the shape a screen asks for. The variants differ in how far apart the two sides are: separate handlers over shared tables, separate tables in one database, a separate store updated asynchronously, or an event store as the write side.",
    "The examples use a ticket-sales service with two operations: buying a seat, which must never sell the same seat twice, and reading the seat map, which lists every seat in the hall.",
  ],
  pieces: [
    { id: "client", label: "Box office app", shape: "actor", sheet: true },
    { id: "api", label: "Tickets API", sub: "HTTP endpoints" },
    { id: "cmd", label: "Buy seat handler", sheet: true },
    { id: "query", label: "Seat map handler", sheet: true },
    { id: "order", label: "Order", sub: "seat rules", shape: "core" },
    { id: "repo", label: "Order repository", sheet: true },
    { id: "db", label: "Database", shape: "store", sheet: true },
    { id: "readdb", label: "Read store", shape: "store", sheet: true },
    { id: "projector", label: "Projector", sheet: true },
  ],
  regions: [
    { id: "write", label: "Write side" },
    { id: "read", label: "Read side" },
    { id: "dbr", label: "One database, one transaction" },
  ],
  arrows: [
    { id: "c-client-api", from: "client", to: "api", kind: "call", label: "HTTP", route: { out: "right", in: "left" } },
    { id: "c-api-cmd", from: "api", to: "cmd", kind: "call", route: { out: "bottom", in: "top", outAt: 0.2, mid: 0.54 } },
    { id: "c-api-query", from: "api", to: "query", kind: "call", route: { out: "bottom", in: "top" } },
    { id: "c-cmd-order", from: "cmd", to: "order", kind: "call", route: { out: "bottom", in: "top" } },
    { id: "c-cmd-repo", from: "cmd", to: "repo", kind: "call", route: { out: "right", in: "left", inAt: 0.167 } },
    { id: "c-repo-db", from: "repo", to: "db", kind: "call", route: { out: "bottom", in: "top", inAt: 0.754 } },
    { id: "c-query-db", from: "query", to: "db", kind: "call", route: { out: "bottom", in: "top", inAt: 0.757 } },
    { id: "c-query-read", from: "query", to: "readdb", kind: "call", route: { out: "bottom", in: "top" } },
    { id: "c-repo-read", from: "repo", to: "readdb", kind: "call", route: { out: "bottom", in: "top", outAt: 0.86, inAt: 0.14, mid: 0.32 } },
    { id: "c-db-read", from: "db", to: "readdb", kind: "call", route: { out: "right", in: "left" } },
    { id: "e-db-proj", from: "db", to: "projector", kind: "event", route: { out: "bottom", in: "top", outAt: 0.25, inAt: 0.127 } },
    { id: "c-proj-read", from: "projector", to: "readdb", kind: "call", route: { out: "top", in: "bottom", outAt: 0.757 } },
    { id: "c-proj-db", from: "projector", to: "db", kind: "call", route: { out: "top", in: "bottom", outAt: 0.29, inAt: 0.601 } },
  ],
  variants: [
    {
      id: "one-model",
      label: "One model",
      pieces: {
        client,
        api,
        cmd: { x: 0, y: 124, w: 446, h: 140 },
        order: { x: 484, y: 124, w: 150, h: 34 },
        repo: { x: 484, y: 172, w: 236, h: 92 },
        db: oneDatabase,
      },
      regions: {},
      labels: { cmd: "Booking service" },
      arrows: ["c-client-api", "c-api-cmd", "c-cmd-order", "c-cmd-repo", "c-repo-db"],
      routes: {
        "c-cmd-order": { out: "right", in: "left", outAt: 0.121 },
        "c-cmd-repo": { out: "right", in: "left", outAt: 0.671 },
        "c-repo-db": { out: "bottom", in: "top", inAt: 0.836 },
      },
    },
    {
      id: "split",
      label: "Split handlers",
      pieces: { ...handlers, query: { ...query, h: 140 }, db: oneDatabase },
      regions: { write: side(0, 134), read: side(370, 172) },
      arrows: ["c-client-api", "c-api-cmd", "c-api-query", "c-cmd-order", "c-cmd-repo", "c-repo-db", "c-query-db"],
      routes: { "c-repo-db": { out: "bottom", in: "top", inAt: 0.361 } },
    },
    {
      id: "same-tx",
      label: "Read tables",
      pieces: { ...handlers, db: store(8, 290, 248), readdb: store(378, 290, 248) },
      regions: { write: side(0, 134), read: side(370, 134), dbr: { x: 0, y: 262, w: 720, h: 284 } },
      labels: { db: "Write tables", readdb: "Read table" },
      arrows: ["c-client-api", "c-api-cmd", "c-api-query", "c-cmd-order", "c-cmd-repo", "c-repo-db", "c-repo-read", "c-query-read", "c-db-read"],
      routes: { "c-repo-db": { out: "bottom", in: "top", outAt: 0.4, inAt: 0.705 } },
    },
    {
      id: "read-store",
      label: "Read store",
      pieces: lagging,
      regions: { write: side(0, 316), read: side(370, 316) },
      labels: { db: "Write database" },
      arrows: ["c-client-api", "c-api-cmd", "c-api-query", "c-cmd-order", "c-cmd-repo", "c-repo-db", "c-query-read", "e-db-proj", "c-proj-read", "c-proj-db"],
    },
    {
      id: "sourced",
      label: "Event sourced",
      pieces: lagging,
      regions: { write: side(0, 316), read: side(370, 316) },
      labels: { db: "Event store" },
      arrows: ["c-client-api", "c-api-cmd", "c-api-query", "c-cmd-order", "c-cmd-repo", "c-repo-db", "c-query-read", "e-db-proj", "c-proj-read"],
    },
  ],
  scenarios: [
    { id: "buy", label: "Buy a seat", tone: "write" },
    { id: "map", label: "Open the seat map", tone: "read" },
    { id: "buy-map", label: "Buy, then open the map", tone: "write" },
    { id: "wait", label: "Map waits for the sale", tone: "read", variants: ["read-store", "sourced"] },
    { id: "stale", label: "Sell from a stale map", tone: "fail", variants: ["read-store", "sourced"] },
    { id: "rebuild", label: "Rebuild the read model", tone: "event", variants: ["same-tx", "read-store", "sourced"] },
  ],
  sections: [
    {
      id: "one-model",
      title: "One model",
      variant: "one-model",
      focus: ["cmd", "repo", "order", "db"],
      play: "map",
      body: [
        "Without CQRS, one [[cmd|Booking service]] and one [[repo|Order repository]] serve both operations. A purchase loads the seat as an entity, asks [[order|Order]] whether it can be sold and saves the order. The seat map loads every seat through the same repository and maps the entities to the response. With one model there is one place to change and nothing to keep in sync, so for a service with a handful of screens I would leave it there.",
      ],
    },
    {
      id: "two-jobs",
      title: "Two different jobs",
      variant: "one-model",
      focus: ["cmd", "order", "db"],
      play: "buy",
      body: [
        "A purchase touches one seat and has to be correct. [[order|Order]] checks that the seat is free, and the transaction, with a unique constraint or a version check, stops two clerks selling the same seat at the same moment. The data involved is small and the code is mostly rules.",
        "The seat map touches every seat, has no rules and is requested far more often than seats are sold. It wants a flat list in the shape the screen draws, joined with rows and price bands, and it can be cached. Serving it through the entity means loading objects built for rules and discarding most of what they hold. Over time the entity gains properties and the repository gains methods that exist only for screens.",
      ],
    },
    {
      id: "split-handlers",
      title: "Split handlers",
      variant: "split",
      focus: ["query", "c-query-db", "db"],
      play: "map",
      body: [
        "The lightest form of CQRS gives commands and queries separate handlers. [[cmd|Buy seat handler]] loads through the repository, lets Order apply the rules and saves. [[query|Seat map handler]] runs one SQL query against the [[c-query-db|same tables]] and returns a flat seat map without loading an entity.",
        "Greg Young's original description of CQRS asks for nothing more than this split. Both sides share one schema, so a read that follows a write always sees it. In .NET this is often wired through a mediator library with one class per command and per query. A service with separate command and query methods does the same job.",
      ],
    },
    {
      id: "read-tables",
      title: "Read tables in the same transaction",
      variant: "same-tx",
      focus: ["readdb", "c-repo-read", "dbr"],
      play: "buy",
      body: [
        "Read tables give queries their own tables in the same database. The [[readdb|read table]] holds one row per seat with everything the screen needs already joined, and the purchase updates it in the [[c-repo-read|same transaction]] that saves the order.",
        "Reads stay current because the order and its read rows commit together. The cost moves to the write, which does an extra update on every purchase and rolls back the sale when that update fails. A schema change on either side means editing the code that runs inside the purchase transaction. I reach for this when one query is slow and the rest of the service does not need more machinery.",
      ],
    },
    {
      id: "read-store",
      title: "A separate read store",
      variant: "read-store",
      focus: ["db", "projector", "readdb", "e-db-proj", "c-proj-read"],
      play: "buy",
      body: [
        "With a separate read store, the purchase commits only to the [[db|write database]]. In the same transaction it inserts a seat-sold event into an outbox table, which holds events until they are processed. A [[projector|projector]], a background worker, polls the outbox, applies each event to the [[readdb|read store]] and marks its row as done.",
        "Because the event is written in the sale's transaction, every committed sale has an event and a rolled-back sale has none. Publishing to a message broker after the commit instead loses the event if the process stops between the commit and the publish.",
        "Delivery is at least once. If the projector crashes after updating the read store and before marking the row, it reads the same event again after a restart. Its updates therefore have to be idempotent, giving the same result whether an event arrives once or twice. Marking a seat as sold is idempotent, while adding one to a counter of sold seats counts the sale twice.",
        "The read store can use whatever suits the query, for example one document per performance in a document database, and it scales and fails separately from the write side.",
      ],
      snippet: {
        lang: "ts",
        code: `await db.transaction(async (tx) => {
  await tx.orders.insert(order);
  await tx.seats.markSold(order.seat);
  await tx.outbox.insert(seatSold(order));
});`,
      },
    },
    {
      id: "eventual",
      title: "Eventual consistency",
      variant: "read-store",
      focus: ["client", "db", "readdb", "projector"],
      play: "buy-map",
      body: [
        "Eventual consistency means a committed write reaches the read store after a delay. Normally the delay is the projector's polling interval plus a few milliseconds. If the projector stops, the delay lasts until it restarts and works through the backlog.",
        "A clerk who sells a seat gets a confirmation, but a seat map loaded straight after can still show the seat as free, because the projector has not applied the event yet. Selling it again fails with a conflict, since the write side checks against its own data. Nothing is lost or sold twice, but the screen contradicts what the clerk just did.",
      ],
    },
    {
      id: "hiding-the-lag",
      title: "Hiding the lag",
      variant: "read-store",
      focus: ["query", "readdb", "projector", "client", "c-client-api"],
      play: "wait",
      body: [
        "Most mitigations target the user who made the change. The cheapest is to return the new state of the seat from the command, so the app can update its own copy of the map. The app can also keep a list of its pending changes and draw them over whatever the read store returns until the read store agrees.",
        "When a reload is unavoidable, the query can serve that user from the write side for a few seconds, or wait for the projector. Waiting needs an event position, the outbox row id or the event's sequence number in the event store. The command returns it, and the query waits, up to a timeout, until the projector has applied that position. Other clerks see the sale when the projector catches up. For a seat map that is usually acceptable, because the purchase itself is always checked on the write side.",
      ],
    },
    {
      id: "command-results",
      title: "What a command returns",
      variant: "read-store",
      focus: ["client", "cmd", "order", "repo", "c-api-cmd"],
      play: "stale",
      body: [
        "The textbook rule, taken from Bertrand Meyer's command-query separation, is that a command returns nothing and the caller queries for the result. Over HTTP that means a POST followed by a GET, and with a lagging read store the GET can miss the write.",
        "I let commands return what the caller needs to continue: the order number, the new state of the seat, the version or event position, and the reason on failure. The split stays intact as long as the command only reports facts about its own write. Once it returns a full read model, the command handler has to build read shapes too, and the two sides are coupled again.",
      ],
    },
    {
      id: "event-sourced",
      title: "Event-sourced write side",
      variant: "sourced",
      focus: ["db", "repo", "order"],
      play: "buy",
      body: [
        "Event sourcing, a separate pattern often paired with CQRS, makes the events that happened the write side's only state and derives current state from them. The [[db|event store]] is append-only and keeps one stream per seat, the seat's events in order. Before a purchase, the [[repo|repository]] reads the seat's stream and replays it into a seat that [[order|Order]] can check.",
        "Saving appends the new event with the stream version the command loaded, which is the number of events it read. If another sale appended to the same stream in between, the versions differ and the append fails with a conflict, which does the job the unique constraint did in the table-based variants.",
        "The projector reads the event store directly, so no outbox is needed. The write side has no tables to query, so every question about current state needs a read model, including the ones asked once during an incident.",
      ],
    },
    {
      id: "rebuild",
      title: "Rebuilding a read model",
      variant: "sourced",
      focus: ["db", "projector", "readdb", "e-db-proj", "c-proj-read"],
      play: "rebuild",
      body: [
        "Because every event is kept, a read model can be rebuilt by replaying the event store from the first event. A new screen gets its own read model the same way, and a bug in the projector is fixed by correcting the code and replaying.",
        "I replay into a new table and switch the query over once it has caught up, so the live map is never half built. A separate read store without an event store has nothing to replay, because processed outbox rows are purged. The same job needs a backfill query against the write tables, which is a second implementation of the projector's logic and can drift from the first.",
      ],
    },
    {
      id: "how-far",
      title: "How far to go",
      variant: "split",
      focus: [],
      body: [
        "Most services I would build stop at split handlers. Queries can read whatever they need, and the write side keeps its rules in one place, for the cost of a naming convention. Read tables in the same transaction come next when a specific query is too slow.",
        "A separate read store pays off when reads need to scale or fail separately from writes, or need a different kind of database. Event sourcing pays off when the history is itself a requirement, such as an audit trail of every sale and refund, or when new read models keep appearing. Both bring a projector to run and monitor, and a lag that every screen has to be designed around.",
      ],
    },
  ],
  compare: {
    title: "Side by side",
    rows: [
      {
        label: "Read after write",
        values: {
          "one-model": "Always current",
          split: "Always current",
          "same-tx": "Always current",
          "read-store": "Lags until projected",
          sourced: "Lags until projected",
        },
      },
      {
        label: "Moving parts",
        values: {
          "one-model": "One service, one database",
          split: "Two kinds of handler",
          "same-tx": "Plus read tables",
          "read-store": "Plus outbox, projector, read store",
          sourced: "Event store, projector, read store",
        },
      },
      {
        label: "Reads come from",
        values: {
          "one-model": "Entities",
          split: "Write tables",
          "same-tx": "Read tables",
          "read-store": "Read store",
          sourced: "Read store",
        },
      },
      {
        label: "Read side down",
        values: {
          "one-model": "Sales stop too",
          split: "Sales stop too",
          "same-tx": "Sales fail with it",
          "read-store": "Sales go on, map goes stale",
          sourced: "Sales go on, map goes stale",
        },
      },
      {
        label: "Rebuild a read model",
        values: {
          "one-model": "Nothing to rebuild",
          split: "Nothing to rebuild",
          "same-tx": "One SQL transaction",
          "read-store": "Backfill query",
          sourced: "Replay events",
        },
      },
      {
        label: "Fits",
        values: {
          "one-model": "Few screens",
          split: "Most services",
          "same-tx": "One slow query",
          "read-store": "Reads that scale separately",
          sourced: "History as a requirement",
        },
      },
    ],
  },
  related: [{ label: "Layered architecture", href: "/blueprints/layered-architecture/" }],
};
