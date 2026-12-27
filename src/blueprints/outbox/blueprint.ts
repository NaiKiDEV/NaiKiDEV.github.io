import type { Blueprint, Box, RegionPlace } from "../kit/types";

const client: Box = { x: 16, y: 2, w: 150, h: 36 };
const api: Box = { x: 16, y: 90, w: 320, h: 88 };
const apiDirect: Box = { x: 16, y: 90, w: 320, h: 116 };
const salesDirect: Box = { x: 16, y: 244, w: 320, h: 194 };
const salesOutbox: Box = { x: 16, y: 216, w: 320, h: 208 };
const relay: Box = { x: 16, y: 462, w: 320, h: 88 };
const broker: Box = { x: 392, y: 90, w: 312, h: 88 };
const consumer: Box = { x: 392, y: 242, w: 312, h: 76 };
const entryDb: Box = { x: 392, y: 356, w: 312, h: 194 };

const salesShort: RegionPlace = { x: 0, y: 62, w: 352, h: 392 };
const salesTall: RegionPlace = { x: 0, y: 62, w: 352, h: 504 };
const entry: RegionPlace = { x: 376, y: 214, w: 344, h: 352 };

const direct = { client, api: apiDirect, "sales-db": salesDirect, broker, consumer, "entry-db": entryDb };
const withRelay = { client, api, "sales-db": salesOutbox, broker, consumer, "entry-db": entryDb, relay };

const directArrows = ["c-client-api", "c-api-db", "e-api-broker", "e-broker-consumer", "c-consumer-edb"];
const relayArrows = ["c-client-api", "c-api-db", "c-relay-db", "e-relay-broker", "e-broker-consumer", "c-consumer-edb"];

export const blueprint: Blueprint = {
  slug: "outbox",
  title: "Outbox and inbox",
  summary: "How a service publishes an event for every change it commits and for none that roll back, and how consumers handle an event that arrives twice or out of order.",
  topics: ["async", "domain"],
  order: 9,
  size: { w: 720, h: 570 },
  intro: [
    "The transactional outbox makes publishing an event part of the database transaction that changes state, so every committed change gets its event and a rolled-back change gets none. The service inserts the event into an outbox table in the same transaction as the change, and a relay, a separate process, publishes the table's rows to the message broker after the commit. The inbox is the consumer's side of the same idea, a table in which the consumer records the id of each message in the transaction that applies it, so a message that arrives twice takes effect once. The variants differ in when the event leaves the service, and in how duplicates and events out of order are handled.",
    "The example is a ticketing backend in which Sales sells and refunds seats and publishes TicketSold and TicketRefunded, and Entry, which checks tickets at the door, builds its own table of tickets from those events.",
  ],
  pieces: [
    { id: "client", label: "Box office app", sub: "browser", shape: "actor" },
    { id: "api", label: "Tickets API", sheet: true },
    { id: "sales-db", label: "Sales database", shape: "store", sheet: true },
    { id: "relay", label: "Relay", sheet: true },
    { id: "broker", label: "Message broker", sheet: true },
    { id: "consumer", label: "Entry consumer", sheet: true },
    { id: "entry-db", label: "Entry database", shape: "store", sheet: true },
  ],
  regions: [
    { id: "sales", label: "Sales" },
    { id: "entry", label: "Entry" },
  ],
  arrows: [
    { id: "c-client-api", from: "client", to: "api", kind: "call", label: "HTTP", route: { out: "bottom", in: "top", inAt: 0.234 } },
    { id: "c-api-db", from: "api", to: "sales-db", kind: "call", route: { out: "bottom", in: "top" } },
    { id: "e-api-broker", from: "api", to: "broker", kind: "event", route: { out: "right", in: "left", outAt: 0.38 } },
    { id: "c-relay-db", from: "relay", to: "sales-db", kind: "call", route: { out: "top", in: "bottom" } },
    { id: "e-relay-broker", from: "relay", to: "broker", kind: "event", route: { out: "right", in: "left", mid: 0.42 } },
    { id: "e-broker-consumer", from: "broker", to: "consumer", kind: "event", route: { out: "bottom", in: "top" } },
    { id: "c-consumer-edb", from: "consumer", to: "entry-db", kind: "call", route: { out: "bottom", in: "top" } },
  ],
  variants: [
    {
      id: "after",
      label: "Publish after commit",
      pieces: direct,
      regions: { sales: salesShort, entry },
      arrows: directArrows,
    },
    {
      id: "before",
      label: "Publish before commit",
      pieces: direct,
      regions: { sales: salesShort, entry },
      arrows: directArrows,
    },
    {
      id: "outbox",
      label: "Outbox",
      pieces: withRelay,
      regions: { sales: salesTall, entry },
      arrows: relayArrows,
    },
    {
      id: "inbox",
      label: "Outbox and inbox",
      pieces: withRelay,
      regions: { sales: salesTall, entry },
      arrows: relayArrows,
    },
    {
      id: "keyed",
      label: "Keyed by order",
      pieces: withRelay,
      regions: { sales: salesTall, entry },
      arrows: relayArrows,
    },
  ],
  scenarios: [
    { id: "sell", label: "Sell a seat", tone: "write" },
    { id: "commit", label: "Commit fails", tone: "fail" },
    { id: "crash", label: "Crash between two writes", tone: "fail" },
    { id: "refund", label: "Sell, then refund", tone: "write" },
  ],
  sections: [
    {
      id: "dual-write",
      title: "The dual-write problem",
      variant: "after",
      focus: ["api", "sales-db", "broker"],
      play: "sell",
      body: [
        "A dual write is one change written to two systems that don't share a transaction. A sale commits an order to the [[sales-db|Sales database]] and publishes TicketSold to the [[broker|message broker]], which delivers it to [[entry|Entry]]. The two writes succeed or fail separately, so a failure between them leaves Sales and Entry disagreeing about whether the order exists.",
        "Two-phase commit, a protocol in which a coordinator asks every participant to prepare and then to commit, can span a database and a broker. Most brokers don't support it, and it holds locks in both systems until the coordinator has heard from each of them. Without it, the order of the two writes decides which failure is possible. When nothing fails, every ordering gives the same result, so tests that never inject a failure can't tell them apart.",
      ],
    },
    {
      id: "after-commit",
      title: "Publishing after the commit",
      variant: "after",
      focus: ["api", "e-api-broker", "entry-db"],
      play: "crash",
      body: [
        "Publishing after the commit never announces a sale that didn't happen, because the order is saved before the event leaves. The risk lies between the two writes. If the process stops there, in a crash or a deployment, the order is saved and its event is never published. Nothing retries it, because the only record that an event was owed was in the memory of the process that stopped.",
        "Entry never learns about the sale, and the guest holding the ticket is turned away at the door. A retry loop around the publish covers a broker that is briefly unavailable, but the loop stops with the process.",
      ],
    },
    {
      id: "before-commit",
      title: "Publishing before the commit",
      variant: "before",
      focus: ["e-api-broker", "sales-db", "entry-db"],
      play: "commit",
      body: [
        "Publishing inside the open transaction, before the commit, removes that gap and creates the opposite one, because the event leaves before the database has decided whether the order exists. If the commit then fails, from a deadlock, a constraint checked at commit or a lost connection, the order rolls back while TicketSold is already on its way, and Entry holds a ticket for an order that doesn't exist. A crash after the publish has the same result, because the database rolls back a transaction whose connection closes.",
        "Both orderings fail because the request makes two writes that can't commit together. The outbox stores the event in the same database, in the transaction that makes the change.",
      ],
    },
    {
      id: "outbox",
      title: "The outbox",
      variant: "outbox",
      focus: ["sales-db", "relay", "c-api-db", "c-relay-db", "e-relay-broker"],
      play: "sell",
      body: [
        "The [[sales-db|Sales database]] gets an outbox table, and the sale inserts TicketSold into it in the transaction that inserts the order. Both rows commit or neither does, so every committed order has its event and a rolled-back order has none. The request ends at the commit and doesn't wait for the broker, so a broker outage delays delivery without stopping sales.",
        "The [[relay|relay]] polls the table, publishes the unpublished rows to the broker oldest first, waits for the broker to confirm them and marks them published. Entry learns about a sale up to one polling interval after the commit, plus the time to deliver. If the relay stops, sales go on and Entry falls behind without any error, so the age of the oldest unpublished row is the number to alert on. In [CQRS](/blueprints/cqrs/) the outbox is read by a projector instead, which applies the events to a read store in the same service.",
      ],
      snippet: {
        lang: "ts",
        code: `await db.transaction(async (tx) => {
  await tx.orders.insert(order);
  await tx.outbox.insert(ticketSold(order));
});`,
      },
    },
    {
      id: "at-least-once",
      title: "At-least-once delivery",
      variant: "outbox",
      focus: ["relay", "c-relay-db", "e-relay-broker", "entry-db"],
      play: "crash",
      body: [
        "The relay's own work is again two writes to two systems, since it publishes the rows and then marks them published. If it stops after the broker confirms an event and before the mark, the row is still unpublished after a restart and goes out a second time. Marking first and publishing second would lose the event on a crash instead. The outbox accepts duplicates because a consumer can detect a duplicate, and nothing can detect an event that was never sent.",
        "The result is at-least-once delivery, in which every event arrives and some arrive more than once. Brokers add duplicates of their own, since a consumer that stops after handling a message and before acknowledging it receives the message again. Entry's handler inserts a ticket row for each TicketSold, so a second copy gives the order a second ticket and Entry expects one more guest than Sales sold.",
      ],
      snippet: {
        lang: "ts",
        code: `const rows = await db.outbox.unpublished({ limit: 100 });
await broker.publishAll(rows.map((row) => row.message));
await db.outbox.markPublished(rows.map((row) => row.id));`,
      },
    },
    {
      id: "inbox",
      title: "The inbox",
      variant: "inbox",
      focus: ["consumer", "entry-db", "c-consumer-edb"],
      play: "crash",
      body: [
        "Entry's [[entry-db|inbox]] is a table in the Entry database with the id of every message Entry has processed. Its handler opens a transaction, inserts the message id into the inbox, applies the event and commits. When a second copy of the message arrives, the insert fails on the inbox's primary key, the transaction rolls back, and the handler acknowledges the message without applying it again.",
        "The check holds because the id and the change commit together. Recording the id after the commit, or in a cache, reopens the two-write gap on the consumer's side. The id has to come from the producer, written into the outbox row with the event, because a second publish from the relay is a new message to the broker, with a new id of the broker's own.",
      ],
    },
    {
      id: "natural",
      title: "Idempotent handlers without an inbox",
      variant: "inbox",
      focus: ["entry-db"],
      body: [
        "A handler is idempotent when applying a message twice leaves the same state as applying it once, and an idempotent handler needs no inbox. If Entry kept one ticket per order and inserted it only when none exists, a second TicketSold would change nothing. Setting a value instead of adding to it, and applying a change only when its version is newer than the stored one, behave the same way.",
        "Effects that add or send can't be written like that, such as adding a ticket's price to the night's takings or emailing the ticket, and those need the inbox. An email is outside the consumer's transaction even with an inbox, so a crash after sending and before committing sends it again, unless the email provider accepts an idempotency key. I make a handler idempotent by design when the data allows it, and add an inbox to the ones that count or send.",
      ],
    },
    {
      id: "order",
      title: "Events out of order",
      variant: "inbox",
      focus: ["broker", "consumer", "e-broker-consumer"],
      play: "refund",
      body: [
        "When a clerk refunds an order straight after selling it, both events can be waiting in the outbox together, and the relay publishes them in order. Entry runs more than one [[consumer|consumer instance]], and by default the broker gives each message to whichever instance is free, so the sale and the refund can be handled at the same time. If the sale handler has more work to do before it inserts the ticket, the refund handler finishes first.",
        "The refund finds no ticket to void, the sale then inserts one, and Entry ends with a valid ticket for a refunded order. The inbox doesn't prevent this, because neither message is a duplicate.",
      ],
    },
    {
      id: "keys",
      title: "Ordering by key",
      variant: "keyed",
      focus: ["broker", "e-broker-consumer", "consumer"],
      play: "refund",
      body: [
        "Events need to stay in order per [aggregate](/blueprints/aggregates/) (the unit the domain model loads and saves as a whole), which here means per order. An order's refund must be handled after its sale, while events of different orders can be handled in any order. Publishing with the order number as the partition key (a message group in some brokers) puts an order's events in one ordered queue, which the [[broker|broker]] hands to one consumer at a time, while different orders still spread across instances.",
        "A global order would need one relay, one partition and one consumer, which caps throughput at what that consumer can do. With ordering by key, a message that keeps failing blocks every later message with its key, and in Kafka every later message in its partition, until it succeeds or is moved to a dead-letter queue, a side queue for messages that can't be processed. The relay has to keep the order too, which one relay reading rows by id does, while two relays publishing in parallel can swap an order's events.",
      ],
    },
    {
      id: "relay-kinds",
      title: "Polling or log tailing",
      variant: "keyed",
      focus: ["relay", "c-relay-db", "sales-db"],
      body: [
        "A polling relay queries the outbox table on an interval. It needs nothing beyond SQL, and it costs the interval in latency plus a query that runs whether or not there is anything to publish. A polling relay that remembers only the highest id it published can skip rows, because ids are assigned when a row is inserted and not when it commits, and a transaction that commits late can leave a lower id behind the relay's position. Marking each row published avoids that.",
        "Log tailing, a form of change data capture (CDC), reads the database's transaction log instead, such as the write-ahead log in PostgreSQL or the binlog in MySQL, and publishes each outbox insert once it is committed. Latency drops to milliseconds and the table is never queried. It needs a connector such as Debezium, database settings that keep the log available to it, and someone to operate both. A CDC relay saves its log position after publishing, so it delivers at least once for the same reason a polling relay does.",
      ],
    },
    {
      id: "cleanup",
      title: "Cleaning up both tables",
      variant: "keyed",
      focus: ["sales-db", "entry-db"],
      body: [
        "The outbox gains one row per event. Deleting each row once it is published keeps the table small and leaves nothing to inspect. Marking rows published and deleting them in batches after a few days keeps a record for debugging, and a way to publish an event again after a consumer bug. With log tailing, the row can be deleted in the transaction that inserts it, because the connector reads the insert from the log.",
        "The inbox grows the same way, and a row can only be deleted once no copy of its message can still arrive. That window depends on how long the broker keeps messages and how far back the relay can republish, so I keep inbox rows at least as long as the broker's retention.",
      ],
    },
    {
      id: "when-not",
      title: "When the outbox isn't worth it",
      variant: "keyed",
      focus: [],
      body: [
        "The outbox exists because the change and the event go to different systems. In a [modular monolith](/blueprints/bounded-contexts/), where Sales and Entry keep their schemas in one database, Entry can update its tables in the sale's transaction and neither failure can happen. When a lost event costs little, such as one that refreshes a cache that expires anyway, publishing after the commit is enough.",
        "I add an outbox once an event crosses into a database that Sales doesn't own, and a lost or invented event would leave the two disagreeing about something a clerk or a guest relies on. The inbox follows as soon as a handler does something a second copy would repeat.",
      ],
    },
  ],
  compare: {
    title: "Side by side",
    rows: [
      {
        label: "Crash between two writes",
        values: {
          after: "Event lost",
          before: "Event for a rolled-back sale",
          outbox: "Duplicate event applied",
          inbox: "Duplicate skipped",
          keyed: "Duplicate skipped",
        },
      },
      {
        label: "Commit fails",
        values: {
          after: "Nothing published",
          before: "Event for a rolled-back sale",
          outbox: "Nothing published",
          inbox: "Nothing published",
          keyed: "Nothing published",
        },
      },
      {
        label: "Commit to publish",
        values: {
          after: "Immediate",
          before: "Before the commit",
          outbox: "Up to one polling interval",
          inbox: "Up to one polling interval",
          keyed: "Up to one polling interval",
        },
      },
      {
        label: "Sale and refund of one order",
        values: {
          after: "Can swap",
          before: "Can swap",
          outbox: "Can swap",
          inbox: "Can swap",
          keyed: "Kept in order",
        },
      },
      {
        label: "Added parts",
        values: {
          after: "None",
          before: "None",
          outbox: "Outbox table, relay",
          inbox: "Plus an inbox table",
          keyed: "Plus a partition key",
        },
      },
    ],
  },
  related: [
    { label: "CQRS", href: "/blueprints/cqrs/" },
    { label: "Bounded contexts", href: "/blueprints/bounded-contexts/" },
    { label: "Event sourcing", href: "/blueprints/event-sourcing/" },
  ],
};
