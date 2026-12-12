import type { Blueprint } from "../kit/types";

const client = { x: 110, y: 10, w: 150, h: 38 };
const support = { x: 540, y: 10, w: 150, h: 38 };
const api = { x: 270, y: 96, w: 180, h: 46 };
const seat = { x: 40, y: 200, w: 140, h: 46 };
const repo = { x: 285, y: 200, w: 150, h: 46 };

const tables = {
  client,
  support,
  api,
  seat,
  repo,
  db: { x: 150, y: 350, w: 150, h: 64 },
  state: { x: 450, y: 350, w: 150, h: 64 },
};
const oneTransaction = { x: 120, y: 314, w: 510, h: 130 };

const sourced = {
  client,
  support,
  api,
  seat,
  repo,
  db: { x: 285, y: 350, w: 150, h: 64 },
  projector: { x: 150, y: 480, w: 140, h: 46 },
  readdb: { x: 400, y: 530, w: 140, h: 62 },
};

export const blueprint: Blueprint = {
  slug: "event-sourcing",
  title: "Event sourcing",
  summary: "Keeping the events that happened as the source of truth and deriving state from them, compared with history tables and events stored beside the state.",
  topics: ["domain", "state"],
  order: 8,
  size: { w: 720, h: 620 },
  intro: [
    "Event sourcing stores every change to an aggregate (a unit of the domain model that is loaded and saved as a whole) as an event appended to that aggregate's stream, and derives the current state by replaying the stream. Because nothing is updated in place, the history holds every change, and any past state can be rebuilt by replaying up to that point. The variants differ in what the source of truth is: a table of current state with a history table beside it, the same table with domain events written in the same transaction, or the events alone, with or without snapshots that shorten a replay.",
    "The example is a box office selling the seats of one hall for every night of a season, with one stream per seat.",
  ],
  pieces: [
    { id: "client", label: "Box office app", sub: "clerks", shape: "actor" },
    { id: "support", label: "Support", sub: "database console", shape: "actor" },
    { id: "api", label: "Tickets API", sub: "commands" },
    { id: "seat", label: "Seat", sub: "sale rules", shape: "core" },
    { id: "repo", label: "Seat repository", sub: "rows" },
    { id: "state", label: "Seats table", sub: "current state", shape: "store" },
    { id: "db", label: "History table", sub: "a row per change", shape: "store" },
    { id: "snap", label: "Snapshot store", sub: "cache", shape: "store" },
    { id: "projector", label: "Projector", sub: "background worker" },
    { id: "readdb", label: "Read store", sub: "seat map", shape: "store" },
  ],
  regions: [{ id: "dbr", label: "One transaction" }],
  arrows: [
    { id: "c-client-api", from: "client", to: "api", kind: "call" },
    { id: "c-support-state", from: "support", to: "state", kind: "call", label: "by hand" },
    { id: "c-support-api", from: "support", to: "api", kind: "call" },
    { id: "c-api-seat", from: "api", to: "seat", kind: "call" },
    { id: "c-api-repo", from: "api", to: "repo", kind: "call" },
    { id: "c-repo-state", from: "repo", to: "state", kind: "call" },
    { id: "c-repo-log", from: "repo", to: "db", kind: "call" },
    { id: "c-repo-snap", from: "repo", to: "snap", kind: "call" },
    { id: "e-log-proj", from: "db", to: "projector", kind: "event" },
    { id: "c-proj-read", from: "projector", to: "readdb", kind: "call" },
  ],
  variants: [
    {
      id: "audit",
      label: "History table",
      pieces: tables,
      regions: { dbr: oneTransaction },
      arrows: ["c-client-api", "c-support-state", "c-api-seat", "c-api-repo", "c-repo-state", "c-repo-log"],
    },
    {
      id: "alongside",
      label: "Events alongside",
      pieces: {
        ...tables,
        projector: { x: 40, y: 480, w: 140, h: 46 },
        readdb: { x: 300, y: 530, w: 140, h: 62 },
      },
      regions: { dbr: oneTransaction },
      labels: { db: "Events table" },
      subs: { db: "domain events" },
      arrows: ["c-client-api", "c-support-state", "c-api-seat", "c-api-repo", "c-repo-state", "c-repo-log", "e-log-proj", "c-proj-read"],
    },
    {
      id: "sourced",
      label: "Event sourced",
      pieces: sourced,
      regions: {},
      labels: { db: "Event store" },
      subs: { db: "append-only streams", repo: "replays streams", support: "admin screen" },
      arrows: ["c-client-api", "c-support-api", "c-api-seat", "c-api-repo", "c-repo-log", "e-log-proj", "c-proj-read"],
    },
    {
      id: "snapshots",
      label: "With snapshots",
      pieces: { ...sourced, snap: { x: 30, y: 350, w: 120, h: 64 } },
      regions: {},
      labels: { db: "Event store" },
      subs: { db: "append-only streams", repo: "snapshot, then replay", support: "admin screen" },
      arrows: ["c-client-api", "c-support-api", "c-api-seat", "c-api-repo", "c-repo-log", "c-repo-snap", "e-log-proj", "c-proj-read"],
    },
  ],
  scenarios: [
    { id: "buy", label: "Buy a seat", tone: "write" },
    { id: "race", label: "Two clerks buy the same seat", tone: "write" },
    { id: "load", label: "Load a seat", tone: "read" },
    { id: "fix", label: "Support frees a seat", tone: "write" },
    { id: "rebuild", label: "Rebuild the seat map", tone: "event" },
    { id: "old", label: "Read an old sale", tone: "read" },
  ],
  sections: [
    {
      id: "history-table",
      title: "A history table",
      variant: "audit",
      focus: ["state", "db", "dbr"],
      play: "buy",
      body: [
        "A common way to keep history leaves the current state in tables and adds a history table. A sale updates the seat's row in the [[state|seats table]] and inserts a row describing the change into the [[db|history table]] in the [[dbr|same transaction]], so every committed sale has its history row. Rules, loads and reports keep using the seats table, which is why this fits an existing service with one migration.",
        "No code reads the history to decide anything. It answers questions such as which order bought a seat for a given night and when, which covers most of what an audit asks for.",
      ],
    },
    {
      id: "drift",
      title: "Where the history drifts",
      variant: "audit",
      focus: ["support", "state", "c-support-state"],
      play: "fix",
      body: [
        "The history table has every change only while every change goes through the code that writes it. A [[support|support engineer]] who frees a seat with a statement in a database console changes the seats table and writes no history row, and so does a data migration or a bulk job added later. Nothing detects the gap, because no state is ever derived from the history.",
        "Database triggers close part of the gap by writing a history row for every update, manual ones included. They record columns rather than intent, so the row says that a seat went from sold to free and not whether that was a refund, a mistake or a moved booking. I treat this kind of history as a best-effort record, useful for support and audits, and never as something to rebuild state from.",
      ],
    },
    {
      id: "alongside",
      title: "Events alongside state",
      variant: "alongside",
      focus: ["db", "projector", "readdb", "e-log-proj"],
      play: "buy",
      body: [
        "The next step writes a domain event, a record of something that happened in the business's own terms, such as a seat-sold event with the date, order and price. The sale appends it to an [[db|events table]] in the same transaction that updates the [[state|seats table]], which stays the source of truth for rules and loads. This is the outbox pattern (events saved with the change and processed after the commit), with the events kept once they are processed.",
        "The events serve other readers. A [[projector|projector]], a background worker, applies them in order to a read model, data kept in the shape a screen asks for, in a [[readdb|read store]], and other services can receive them instead of polling the tables. The cost is an event to design for every change and a projector to run and monitor.",
      ],
    },
    {
      id: "disagree",
      title: "When the state and the events disagree",
      variant: "alongside",
      focus: ["support", "state", "readdb"],
      play: "fix",
      body: [
        "The seats table and the events agree only while both are written by the same code. A fix in a database console updates the row, writes no event and leaves the [[readdb|read store]] showing the seat as sold. Rebuilding the read store from the events repeats the mistake, because the state was never derived from the events.",
        "The usual repair is to append a correcting event by hand, which works only once someone has noticed the difference.",
      ],
    },
    {
      id: "aggregate",
      title: "An event-sourced aggregate",
      variant: "sourced",
      focus: ["db", "repo", "seat"],
      play: "buy",
      body: [
        "With event sourcing, the append-only [[db|event store]] holds the only state. Each aggregate has a stream there, the ordered list of its events, so a seat's stream holds every hold, expiry, sale and refund of the season. To sell a seat, the [[repo|repository]] reads its stream and replays it, applying each event in order to an empty [[seat|Seat]] until it reaches the current state. Seat checks that it is free on the requested date and returns a new seat-sold event instead of changing a field, and the repository appends the event to the stream.",
        "The replayed Seat holds only what its rules need, such as the dates it is sold for. Other questions, such as which order had the seat on an earlier night, are answered from the events or from a read model built for that question.",
      ],
    },
    {
      id: "expected-version",
      title: "Appending with an expected version",
      variant: "sourced",
      focus: ["db", "repo", "c-repo-log"],
      play: "race",
      body: [
        "A stream's version is the number of events in it. The repository appends with the version it loaded as the expected version, and the event store accepts the append only if the stream is still at that version. This is optimistic concurrency: no lock is held while the request runs, and a concurrent change shows up as a refused append.",
        "When two clerks sell the same seat for the same date at once, both load the same version and both pass the rule. The first append moves the stream to a new version and the second is refused. Its handler reloads, and the replay now includes the first sale, so the rule rejects the second clerk. The check covers the whole stream, so two clerks selling the seat for different dates also collide, and one of them retries.",
      ],
    },
    {
      id: "replay",
      title: "Rebuilding state by replay",
      variant: "sourced",
      focus: ["repo", "db"],
      play: "load",
      body: [
        "Every load replays the whole stream. Events are small and applying one is a few assignments, so the cost is mostly reading them from the store, and it grows with the stream. Streams that stay short, such as an order with a handful of events, never need anything more.",
        "Replay also lets the aggregate change shape freely. A new rule that needs a value Seat never kept, such as how often a seat was refunded this season, is a code change. The next load replays the same events into the new shape, and no stored state has to be migrated.",
      ],
    },
    {
      id: "projections",
      title: "Projections",
      variant: "sourced",
      focus: ["projector", "readdb", "e-log-proj"],
      play: "rebuild",
      body: [
        "A projection turns events into a read model, here the seat map for each date. The [[projector|projector]] reads all streams in the order the events were stored, using the store's global position (a sequence number across all streams), and saves the last position it applied as its checkpoint. After a restart it continues from the checkpoint and may apply an event twice, so applying an event twice must give the same result. Marking a seat as sold for a night does, while adding one to a counter of sold seats does not.",
        "Rebuilding a projection replays the store from the first event into a new table and switches reads over once it has caught up. That makes new read models cheap to add and lets a projector bug be fixed by replaying, at the cost of reading every event of every stream.",
      ],
    },
    {
      id: "snapshots",
      title: "Snapshots",
      variant: "snapshots",
      focus: ["snap", "repo", "c-repo-snap"],
      play: "load",
      body: [
        "A snapshot is an aggregate's state saved with the version it was taken at. The repository writes one to a [[snap|snapshot store]] after a fixed number of events. A load reads the latest snapshot and replays only the events after its version.",
        "Snapshots pay off when streams reach thousands of events, or when a busy aggregate is loaded many times a second. For shorter streams I would measure first, and ask whether the stream needs to be that long. A stream per seat and date stays at a handful of events, but moving a booking to the next night then spans two streams and cannot be checked in one append.",
      ],
    },
    {
      id: "cache",
      title: "A snapshot is a cache",
      variant: "snapshots",
      focus: ["snap", "db"],
      body: [
        "The stream stays the source of truth, and a snapshot is derived from it. Deleting every snapshot changes only how long loads take, because the next load replays from the first event. That is also how snapshots are versioned: when Seat gains a field, snapshots in the old shape are discarded and taken again from the events, never migrated.",
        "A snapshot does not need to be written in the append's transaction, since losing one costs a slower load. Projections never read snapshots, because a snapshot holds only what the aggregate's rules need and is not a record of what happened.",
      ],
    },
    {
      id: "event-shape",
      title: "Changing an event's shape",
      variant: "sourced",
      focus: ["db", "repo"],
      play: "old",
      body: [
        "Stored events are never edited, but their shape changes with the service. When a price changes from a bare amount to an amount with a currency, older sale events still hold the bare amount. Each event is stored with a schema version, and an upcaster, a function that converts an old shape to the current one, runs as the event is read. Code after the upcaster sees only the current shape.",
        "Upcasters accumulate, one for each change, and run on every read of an old event for as long as it exists. A new optional field needs none if readers accept it missing. When the chain grows long, some teams copy the store into a new one with every event rewritten in the current shape, which removes the upcasters at the price of migrating the whole history. Greg Young's book Versioning in an Event Sourced System covers these options in detail.",
      ],
      snippet: {
        lang: "ts",
        code: `function upcast(e: StoredEvent): SeatEvent {
  if (e.type === "SeatSold" && e.schema === 1) {
    const amount = e.data.price.toFixed(2);
    return { ...e.data, price: { amount, currency: "EUR" } };
  }
  return e.data;
}`,
      },
    },
    {
      id: "personal-data",
      title: "Personal data in an append-only log",
      variant: "sourced",
      focus: ["db", "readdb"],
      body: [
        "Privacy law such as the GDPR gives buyers a right to have their personal data erased, and an append-only stream has no delete. One answer keeps personal data out of events: a sale refers to the buyer by a customer id, and the name and email live in a customer table that can be erased. The other, crypto shredding, encrypts the personal fields of each event with a key per customer and deletes the key on request, so the bytes stay but can no longer be read.",
        "Either way, every copy outside the event store needs the same treatment, including projections, snapshots and backups that hold a name. Whether ciphertext without its key counts as erased is a question for lawyers, which is one reason I keep personal data out of events where I can.",
      ],
    },
    {
      id: "not-worth-it",
      title: "When event sourcing is not worth it",
      variant: "audit",
      focus: [],
      body: [
        "Event sourcing changes the whole write side. There are no tables to query, every question needs a projection, every event shape stays readable for as long as the events exist, and a fix means appending a correcting event. Most of a ticketing service, such as venues, prices and the list of performances, is edited through forms and needs at most a history table.",
        "I would event-source the parts where the history is the domain, such as a ledger of payments and refunds, or where questions about past states keep arriving that nobody planned for. Events alongside state cover the common middle ground: other services and read models get business events, and the service keeps tables it can query directly.",
      ],
    },
  ],
  compare: {
    title: "Side by side",
    rows: [
      {
        label: "Source of truth",
        values: { audit: "Seats table", alongside: "Seats table", sourced: "Events", snapshots: "Events" },
      },
      {
        label: "History",
        values: {
          audit: "A row written beside each change",
          alongside: "An event written beside each change",
          sourced: "Every change, since the events are the data",
          snapshots: "Every change, since the events are the data",
        },
      },
      {
        label: "A fix by hand",
        values: {
          audit: "Leaves no history row",
          alongside: "Leaves no event, the read store drifts",
          sourced: "Has to be appended as an event",
          snapshots: "Has to be appended as an event",
        },
      },
      {
        label: "Loading a seat",
        values: { audit: "One row", alongside: "One row", sourced: "Replay of the whole stream", snapshots: "Snapshot plus later events" },
      },
      {
        label: "Concurrent sales",
        values: { audit: "Version on the row", alongside: "Version on the row", sourced: "Expected stream version", snapshots: "Expected stream version" },
      },
      {
        label: "Rebuilding a read model",
        values: { audit: "No read model", alongside: "Replay, repeating any drift", sourced: "Replay of every stream", snapshots: "Replay of every stream" },
      },
      {
        label: "Old shapes",
        values: { audit: "Migrated in place", alongside: "Upcast on read", sourced: "Upcast on read", snapshots: "Upcast on read, old snapshots discarded" },
      },
      {
        label: "Erasing a buyer",
        values: {
          audit: "Delete the rows",
          alongside: "Delete the rows; consumers keep their copies",
          sourced: "Personal data kept out of events, or crypto shredding",
          snapshots: "Personal data kept out of events, or crypto shredding",
        },
      },
      {
        label: "Fits",
        values: {
          audit: "Audit questions on a table-based service",
          alongside: "Integration and read models",
          sourced: "History as part of the domain",
          snapshots: "Long or busy streams",
        },
      },
    ],
  },
  related: [
    { label: "CQRS", href: "/blueprints/cqrs/" },
    { label: "Aggregates", href: "/blueprints/aggregates/" },
    { label: "Persisting aggregates", href: "/blueprints/persisting-aggregates/" },
  ],
};
