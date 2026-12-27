import type { Blueprint, Box } from "../kit/types";

const client: Box = { x: 0, y: 2, w: 150, h: 36 };
const provider: Box = { x: 292, y: 2, w: 136, h: 36 };

export const blueprint: Blueprint = {
  slug: "sagas",
  title: "Sagas and process managers",
  summary: "How a business process that spans several contexts runs as separate local transactions, and how the committed steps are undone when a later one fails.",
  topics: ["domain", "async"],
  order: 10,
  size: { w: 720, h: 570 },
  intro: [
    "A saga runs a business process that spans several [bounded contexts](/blueprints/bounded-contexts/) as a sequence of local transactions, each committed in one context's own database. When a step fails, the steps already committed are undone by compensations, new business operations such as a refund that cancel a step's effect. A process manager is a component that keeps the state of each run of a saga and sends each context its next command. The variants differ in who knows the sequence: one distributed transaction commits every step together and needs no saga; in choreography each context reacts to the events of the one before; in orchestration a process manager directs the steps.",
    "The example is a ticket purchase in which Sales holds the seats of an order, Payments charges the card through a payment provider, and Entry issues the tickets.",
  ],
  pieces: [
    { id: "client", label: "Box office app", sub: "browser", shape: "actor" },
    { id: "pm", label: "Process manager", sheet: true },
    { id: "pm-db", label: "Process state", shape: "store", sheet: true },
    { id: "scheduler", label: "Scheduler", sub: "due deadlines" },
    { id: "coordinator", label: "Transaction coordinator", sub: "two-phase commit", sheet: true },
    { id: "sales", label: "Sales", sheet: true },
    { id: "payments", label: "Payments", sheet: true },
    { id: "entry", label: "Entry", sheet: true },
    { id: "provider", label: "Payment provider", shape: "external" },
  ],
  regions: [{ id: "r-tx", label: "One distributed transaction" }],
  arrows: [
    { id: "c-client-pm", from: "client", to: "pm", kind: "call", route: { out: "bottom", in: "left", inAt: 0.67 } },
    { id: "c-client-sales", from: "client", to: "sales", kind: "call", route: { out: "bottom", in: "top", outAt: 0.12, inAt: 0.0833 } },
    { id: "c-pm-coord", from: "pm", to: "coordinator", kind: "call", route: { out: "right", in: "right", outAt: 0.5, inAt: 0.5 } },
    { id: "c-coord-sales", from: "coordinator", to: "sales", kind: "call", route: { out: "top", in: "bottom", outAt: 0.1647, inAt: 0.5 } },
    { id: "c-coord-pay", from: "coordinator", to: "payments", kind: "call", route: { out: "top", in: "bottom", outAt: 0.3699, inAt: 0.0755 } },
    { id: "c-coord-entry", from: "coordinator", to: "entry", kind: "call", route: { out: "top", in: "bottom", outAt: 0.8353, inAt: 0.5 } },

    { id: "c-pm-sales", from: "pm", to: "sales", kind: "call", route: { out: "bottom", in: "top", outAt: 0.1144, inAt: 0.4167 } },
    { id: "c-pm-pay", from: "pm", to: "payments", kind: "call", route: { out: "bottom", in: "top", outAt: 0.6017, inAt: 0.3148 } },
    { id: "c-pm-entry", from: "pm", to: "entry", kind: "call", route: { out: "bottom", in: "top", outAt: 0.8559, inAt: 0.2593, mid: 0.66 } },
    { id: "e-sales-pm", from: "sales", to: "pm", kind: "event", route: { out: "top", in: "bottom", outAt: 0.6944, inAt: 0.2415 } },
    { id: "e-pay-pm", from: "payments", to: "pm", kind: "event", route: { out: "top", in: "bottom", outAt: 0.6852, inAt: 0.7712 } },
    { id: "e-entry-pm", from: "entry", to: "pm", kind: "event", route: { out: "top", in: "bottom", outAt: 0.6759, inAt: 0.9322, mid: 0.66 } },
    { id: "c-pm-db", from: "pm", to: "pm-db", kind: "call", route: { out: "right", in: "left", outAt: 0.5, inAt: 0.6494 } },
    { id: "e-sched-pm", from: "scheduler", to: "pm", kind: "event", route: { out: "bottom", in: "top", inAt: 0.6864 } },

    { id: "e-sales-pay", from: "sales", to: "payments", kind: "event", route: { out: "right", in: "left", outAt: 0.1779, inAt: 0.2071 } },
    { id: "e-pay-sales", from: "payments", to: "sales", kind: "event", route: { out: "left", in: "right", outAt: 0.3857, inAt: 0.3313 } },
    { id: "e-sales-entry", from: "sales", to: "entry", kind: "event", route: { out: "right", in: "left", outAt: 0.908, inAt: 0.908 } },
    { id: "e-entry-sales", from: "entry", to: "sales", kind: "event", route: { out: "left", in: "right", outAt: 0.9632, inAt: 0.9632 } },
    { id: "e-pay-entry", from: "payments", to: "entry", kind: "event", route: { out: "right", in: "left", outAt: 0.2071, inAt: 0.1779 } },
    { id: "e-sched-sales", from: "scheduler", to: "sales", kind: "event", route: { out: "top", in: "bottom", inAt: 0.5 } },

    { id: "c-pay-prov", from: "payments", to: "provider", kind: "call", route: { out: "bottom", in: "top", outAt: 0.3796, inAt: 0.3088 } },
    { id: "e-prov-pay", from: "provider", to: "payments", kind: "event", route: { out: "top", in: "bottom", outAt: 0.6912, inAt: 0.6204 } },
  ],
  variants: [
    {
      id: "one",
      label: "One transaction",
      pieces: {
        client,
        pm: { x: 236, y: 2, w: 456, h: 102 },
        sales: { x: 8, y: 160, w: 212, h: 162 },
        payments: { x: 240, y: 160, w: 212, h: 162 },
        entry: { x: 472, y: 160, w: 212, h: 162 },
        provider: { x: 278, y: 368, w: 136, h: 36 },
        coordinator: { x: 0, y: 450, w: 692, h: 110 },
      },
      regions: { "r-tx": { x: 0, y: 134, w: 692, h: 198, quiet: true } },
      labels: { pm: "Purchase handler" },
      routes: {
        "c-pm-sales": { out: "bottom", in: "top", outAt: 0.06, inAt: 0.87 },
        "c-pm-pay": { out: "bottom", in: "top", outAt: 0.2412, inAt: 0.5 },
        "c-pm-entry": { out: "bottom", in: "top", outAt: 0.75, inAt: 0.5 },
        "c-pay-prov": { out: "bottom", in: "top", outAt: 0.3774, inAt: 0.3088 },
        "e-prov-pay": { out: "top", in: "bottom", outAt: 0.6912, inAt: 0.6226 },
      },
      arrows: ["c-client-pm", "c-pm-coord", "c-pm-sales", "c-pm-pay", "c-pm-entry", "c-coord-sales", "c-coord-pay", "c-coord-entry", "c-pay-prov", "e-prov-pay"],
    },
    {
      id: "choreo",
      label: "Choreography",
      pieces: {
        client,
        provider,
        sales: { x: 0, y: 92, w: 216, h: 326 },
        payments: { x: 252, y: 92, w: 216, h: 280 },
        entry: { x: 504, y: 92, w: 216, h: 326 },
        scheduler: { x: 48, y: 466, w: 120, h: 36 },
      },
      regions: {},
      routes: {
        "c-pay-prov": { out: "top", in: "bottom", outAt: 0.3796, inAt: 0.3088 },
        "e-prov-pay": { out: "bottom", in: "top", outAt: 0.6912, inAt: 0.6204 },
      },
      arrows: ["c-client-sales", "e-sales-pay", "e-pay-sales", "e-sales-entry", "e-entry-sales", "e-pay-entry", "e-sched-sales", "c-pay-prov", "e-prov-pay"],
    },
    {
      id: "pm",
      label: "Process manager",
      pieces: {
        client,
        scheduler: { x: 300, y: 2, w: 120, h: 36 },
        pm: { x: 36, y: 76, w: 472, h: 162 },
        "pm-db": { x: 544, y: 7, w: 176, h: 231 },
        sales: { x: 0, y: 296, w: 216, h: 200 },
        payments: { x: 252, y: 296, w: 216, h: 200 },
        entry: { x: 504, y: 296, w: 216, h: 200 },
        provider: { ...provider, y: 532 },
      },
      regions: {},
      arrows: ["c-client-sales", "e-sales-pm", "c-pm-sales", "c-pm-pay", "e-pay-pm", "c-pm-entry", "e-entry-pm", "c-pm-db", "e-sched-pm", "c-pay-prov", "e-prov-pay"],
    },
  ],
  scenarios: [
    { id: "order", label: "Paid order", tone: "write" },
    { id: "declined", label: "Card declined", tone: "fail" },
    { id: "timeout", label: "Provider times out", tone: "fail" },
    { id: "twice", label: "Delivered twice", tone: "event" },
  ],
  sections: [
    {
      id: "one-transaction",
      title: "One transaction around the purchase",
      variant: "one",
      focus: ["coordinator", "r-tx"],
      play: "order",
      body: [
        "A purchase changes data in three places: [[sales|Sales]] holds the order's seats, [[payments|Payments]] records the charge, and [[entry|Entry]] creates the tickets. In one transaction, a failure at any step rolls back the others. When each context has its own database, that takes a distributed transaction. A [[coordinator|transaction coordinator]] runs two-phase commit: it asks every database to prepare, and commits only when all of them have answered that they can.",
        "Every database has to support the protocol, and the seat rows stay locked from the first step until the commit, including while the payment provider answers. If the coordinator fails after the prepare, the databases keep their locks until it recovers, because none of them may decide on its own. Many hosted databases and message brokers can't take part at all, and I wouldn't build a process between services on it.",
      ],
    },
    {
      id: "rollback-limits",
      title: "What a rollback can't undo",
      variant: "one",
      focus: ["provider", "c-pay-prov", "e-prov-pay"],
      play: "timeout",
      body: [
        "The [[provider|payment provider]] is an HTTP API with no prepare step, so the coordinator can't roll back its charge. When the provider takes the money and its answer is lost on the way back, the purchase times out and rolls back. The card is charged, Sales has no record of the order, and the provider's later notification of the capture matches nothing.",
        "The seats also stay locked until the call gives up, and every buyer who wants them waits behind it. Any call outside the participating databases leaves the same gap, so one transaction only fits a process whose steps all live in databases that take part in it.",
      ],
    },
    {
      id: "sagas",
      title: "Sagas",
      variant: "choreo",
      focus: ["sales", "payments", "entry"],
      body: [
        "A rule between two [aggregates](/blueprints/aggregates/), such as releasing the holds of an expired order, needs one event and one handler. A purchase has several steps that can each fail, and a failure late in it has to undo the steps before it. A saga pairs each step with a compensation (also called a compensating transaction), and when a step fails, the compensations of the committed steps run in reverse order.",
        "The purchase has three steps. [[sales|Sales]] places the order and holds the seats, compensated by cancelling the order and releasing them. [[payments|Payments]] charges the card, compensated by a refund. [[entry|Entry]] issues the tickets. Confirming the order afterwards turns the holds into sold seats and has no business reason to fail, so it is a retriable step: it is retried until it succeeds and needs no compensation.",
        "The word saga comes from a paper by Hector Garcia-Molina and Kenneth Salem about long-lived transactions in databases, and process manager from Enterprise Integration Patterns by Gregor Hohpe and Bobby Woolf. Articles and libraries use the two words loosely, and several libraries call their process managers sagas. I use saga for the sequence of steps and compensations, and process manager for one component that runs it.",
      ],
    },
    {
      id: "choreography",
      title: "Choreography",
      variant: "choreo",
      focus: ["e-sales-pay", "e-pay-entry", "e-entry-sales"],
      play: "order",
      body: [
        "In choreography, each context reacts to the events of the one before and publishes its own, and no component holds the process. [[sales|Sales]] commits the order with its seat holds and publishes an order-placed event. [[payments|Payments]] charges on it and publishes a payment-captured event, [[entry|Entry]] issues the tickets on that one, and Sales confirms the order on a tickets-issued event.",
        "Each context inserts its event into an [outbox](/blueprints/outbox/), a table in its own database, in the transaction that makes its change, and a relay publishes the outbox rows to the message broker after the commit. A committed step therefore always gets its event published, and a rolled-back step never does. There is no extra component to run, and each context depends only on the events it subscribes to.",
      ],
    },
    {
      id: "implicit-flow",
      title: "Where the flow lives",
      variant: "choreo",
      focus: ["entry", "e-sales-entry", "e-pay-sales"],
      play: "declined",
      body: [
        "The order of the steps exists only in who subscribes to what. [[entry|Entry]] needs the seats before it can issue tickets, so it also [[e-sales-entry|subscribes to the order-placed event]] and keeps the seats until a payment arrives. When the card is declined, [[e-pay-sales|Payments tells Sales]], which releases the seats, but Entry never hears about it and keeps waiting for a payment. The fix is one more subscription in Entry, and most changes to the process look like that one, spread over several contexts.",
        "Finding out what happens after a payment means reading the handlers of every subscriber. The events also run in a cycle, from Sales to Payments to Entry and back to Sales, so tracing one purchase needs the order number in every message and logs that can be joined on it. For two or three steps that rarely change, I'd still start here.",
      ],
    },
    {
      id: "process-manager",
      title: "Process manager",
      variant: "pm",
      focus: ["pm", "c-pm-sales", "c-pm-pay", "c-pm-entry"],
      play: "order",
      body: [
        "In orchestration, the [[pm|process manager]] reacts to the events of the contexts and sends each of them the next command. Sales still places the order and holds the seats. Its order-placed event starts a process for that order, which tells Payments to charge, then Entry to issue the tickets, then Sales to confirm the order.",
        "The contexts no longer know about each other. Payments publishes its payment-captured event without knowing who reacts, and the sequence with its compensations and deadlines is written in one place. The cost is another component that someone has to own and run. While it is down no purchase moves forward, although the messages for it wait in the broker.",
      ],
    },
    {
      id: "process-state",
      title: "Process state",
      variant: "pm",
      focus: ["pm-db", "c-pm-db"],
      body: [
        "The [[pm-db|process state]] is one row per order, keyed by the order number that every message about the order carries. An id used this way to match messages to a process is a correlation id. The row holds the step the process is at, the seats from the order-placed event, the payment deadline and the ids of the messages already handled.",
        "Each message is handled in one local transaction: load the row, decide, save the new state only if no other handler saved the row since the load, and write the outgoing commands to an outbox in the same commit. A crash at any point leaves either the old state with the message still in the broker, or the new state with its commands waiting to be sent. Kept only in memory, the state of every open purchase would be lost on a restart, and a payment that arrives minutes later would find nothing to continue.",
      ],
    },
    {
      id: "compensation",
      title: "Compensation instead of rollback",
      variant: "pm",
      focus: ["pm", "c-pm-sales", "e-pay-pm"],
      play: "declined",
      body: [
        "A committed step can't be rolled back, because its transaction has ended and other transactions may already have read its data. Its compensation runs as a new transaction: Sales cancels the order and releases its seats, and Payments refunds the charge. When the card is declined, only the first step has committed, so the [[pm|process manager]] runs one compensation and cancels the order.",
        "Compensations leave traces. A refund appears on the buyer's statement next to the charge, and while the seats were held, other buyers saw them as taken. A compensation can also fail, for example when the card was closed after the charge and the refund is refused. The process manager retries it and, when the retries run out, hands the order to a person, so the process needs a step for that as well.",
      ],
    },
    {
      id: "deadlines",
      title: "Deadlines",
      variant: "pm",
      focus: ["scheduler", "e-sched-pm", "pm-db"],
      play: "timeout",
      body: [
        "The seat hold ends ten minutes after the order is placed. The process manager stores that deadline in its state, and the [[scheduler|scheduler]], a component that delivers a message at a stored time, sends a deadline message for the order when it is due. That message is handled like any event, by the current step: a process still waiting for the payment cancels the order, and a finished one ignores it.",
        "A timeout on a call says nothing about the outcome. When the provider's answer is lost, the charge may have gone through, so Payments records it as unknown and waits for the provider's notification. If the hold ends first, the process manager cancels the order, and when the capture arrives after that, it refunds it. A Payments that recorded the timeout as a decline would not wait for the notification, and the card would stay charged for a cancelled order.",
      ],
    },
    {
      id: "duplicates",
      title: "Duplicates and late messages",
      variant: "pm",
      focus: ["pm", "e-pay-pm", "pm-db"],
      play: "twice",
      body: [
        "Messages are [delivered at least once](/blueprints/outbox/), so the [[e-pay-pm|payment-captured event]] can reach the process manager twice, for example when the handler crashes after saving and before acknowledging. The process manager records the id of every message it handles and ignores one it has already seen, so the second copy doesn't ask Entry for tickets again. Each context guards itself as well. Entry issues tickets for an order once, and every charge carries the order number as an idempotency key, which the provider uses to return the first result for a repeated charge instead of charging again.",
        "Messages also arrive late or out of order, such as a capture after the deadline has cancelled the order. The process handles each by its current step: a capture for an order in progress leads to tickets, and a capture for a cancelled order leads to a refund. Every handler has to accept any message at any step, even when the answer is to ignore it.",
      ],
    },
    {
      id: "thin",
      title: "Keeping the process manager thin",
      variant: "pm",
      focus: ["pm"],
      body: [
        "A process manager that sees every step attracts logic. Checking that seats are free, pricing the order and deciding whether a refund is allowed belong to the [aggregates](/blueprints/aggregates/) in Sales and Payments. The process manager decides the order of the steps, what compensates what and what happens at a deadline. Once it reads other contexts' data to make those decisions, it becomes a second owner of their rules.",
        "I keep one process manager per business process, owned by the context the process belongs to, which for a purchase is Sales. A second process, such as exchanging a seat for another performance, gets its own process manager instead of more steps in this one.",
      ],
    },
    {
      id: "choosing",
      title: "Choosing between them",
      variant: "pm",
      focus: [],
      body: [
        "When every step changes data in one database and nothing outside it, one local transaction is enough and no saga is needed. A purchase rarely qualifies, because the charge happens at the provider and commits outside any transaction.",
        "Choreography suits short processes with two or three participants whose order rarely changes. Once the process has deadlines, compensations or branches, I use a process manager, because those rules then sit in one place that can be read and tested.",
      ],
    },
  ],
  compare: {
    title: "Side by side",
    rows: [
      {
        label: "Who knows the sequence",
        values: { one: "The purchase handler", choreo: "Nobody; it is spread over subscriptions", pm: "The process manager" },
      },
      {
        label: "Undoing a step",
        values: { one: "Rollback, except at the provider", choreo: "Each context reacts to failure events", pm: "The process manager sends compensations" },
      },
      {
        label: "Seats locked",
        values: { one: "Until the commit, provider call included", choreo: "Only inside each local transaction", pm: "Only inside each local transaction" },
      },
      {
        label: "A context is down",
        values: { one: "The purchase fails", choreo: "Its events wait in the broker", pm: "Its commands wait in the broker" },
      },
      {
        label: "Changing the sequence",
        values: { one: "Edit the handler", choreo: "Edit several subscribers", pm: "Edit the process manager" },
      },
      {
        label: "Fits",
        values: { one: "Databases that all support it, no outside calls", choreo: "Two or three steps that rarely change", pm: "Deadlines, compensations, branches" },
      },
    ],
  },
  related: [
    { label: "Aggregates", href: "/blueprints/aggregates/" },
    { label: "Bounded contexts", href: "/blueprints/bounded-contexts/" },
    { label: "Outbox and inbox", href: "/blueprints/outbox/" },
  ],
};
