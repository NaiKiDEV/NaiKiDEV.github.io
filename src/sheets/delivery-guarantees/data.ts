export type Step = "receive" | "ack" | "process" | "process+record" | "skip";

export interface Guarantee {
  id: "at-most" | "at-least" | "effectively";
  name: string;
  steps: readonly Step[];
  crashAfter: Step;
  producer: string;
  fails: string;
}

export const STEP_LABEL: Record<Step, string> = {
  receive: "receive",
  ack: "ack",
  process: "process",
  "process+record": "process, store id",
  skip: "id seen, skip",
};

export const GUARANTEES: readonly Guarantee[] = [
  {
    id: "at-most",
    name: "At most once",
    steps: ["receive", "ack", "process"],
    crashAfter: "ack",
    producer: "Sends once, without waiting for the broker to confirm.",
    fails: "A crash after the ack loses the message. Nothing is processed twice.",
  },
  {
    id: "at-least",
    name: "At least once",
    steps: ["receive", "process", "ack"],
    crashAfter: "process",
    producer: "Retries until the broker confirms.",
    fails: "A crash between the work and the ack processes the message again. Nothing is skipped.",
  },
  {
    id: "effectively",
    name: "Effectively once",
    steps: ["receive", "process+record", "ack"],
    crashAfter: "process+record",
    producer: "Retries with the same message id on every attempt.",
    fails: "If the id is stored outside the work's transaction, or the effect is outside that database, such as an email.",
  },
];

export const EXACTLY_ONCE: readonly string[] = [
  "A sender can't tell a lost message from a lost confirmation. Sending again risks a duplicate and not sending risks a loss, so no network protocol can deliver exactly once.",
  "The broker and the consumer's database are separate systems, so the ack and the effect can't commit in one step.",
  "Exactly-once processing is at-least-once delivery plus an idempotent or deduplicated effect. Brokers that offer exactly once mean it inside the broker or within a deduplication window.",
  "It holds per effect: a database write, a call to another service and an email each need their own protection.",
];

export type Outcome = "lost" | "repeated" | "either";

export const SOURCES: readonly { where: string; what: string; outcome: Outcome }[] = [
  { where: "Producer", what: "Retries after a lost confirmation, so the broker stores the message twice.", outcome: "repeated" },
  { where: "Producer", what: "Doesn't wait for a confirmation, and the broker fails before storing the message.", outcome: "lost" },
  { where: "Broker", what: "Confirms a write before replicating it, then fails over to a replica without it.", outcome: "lost" },
  { where: "Consumer", what: "Acks, then crashes before the work is done.", outcome: "lost" },
  { where: "Consumer", what: "Does the work, then crashes or disconnects before the ack.", outcome: "repeated" },
  { where: "Consumer", what: "Runs past the visibility timeout or lease, so a second consumer gets the message.", outcome: "repeated" },
  { where: "Consumer", what: "Commits its position on a timer, apart from the work. A restart repeats or skips messages.", outcome: "either" },
  { where: "Service", what: "Commits to its database and publishes as two steps, and crashes between them.", outcome: "lost" },
  { where: "Outbox relay", what: "Publishes a row, then crashes before marking it sent.", outcome: "repeated" },
];

export const OUTCOME_LABEL: Record<Outcome, string> = {
  lost: "lost",
  repeated: "repeated",
  either: "either",
};

export interface Technique {
  name: string;
  how: string;
  gives: string;
  misses: string;
}

export const TECHNIQUES: readonly Technique[] = [
  {
    name: "Transactional outbox",
    how: "The state change and the outgoing message commit in one database transaction, the message as a row in an outbox table. A relay publishes unsent rows and marks them sent.",
    gives: "A message for every committed change, none for a rolled-back one.",
    misses: "The relay can publish a row twice.",
  },
  {
    name: "Inbox (processed-message table)",
    how: "The consumer inserts the message id into a table with a unique key, in the transaction that does the work. A conflict means the message was processed, so the consumer acks and skips it.",
    gives: "Each message applied once to that database.",
    misses: "Effects in other systems. Ids must be kept as long as a duplicate can arrive.",
  },
  {
    name: "Idempotency key",
    how: "A key derived from the message id goes with the call to another service, which stores it with the result and returns that result for a repeat.",
    gives: "One effect per message at that service.",
    misses: "Services without keys, and repeats after the key expires.",
  },
  {
    name: "Idempotent operation",
    how: "Setting a value, an upsert by a natural key, a delete. Increments, appends, inserts with generated ids, emails and card charges are not idempotent.",
    gives: "Harmless repeats with no extra storage.",
    misses: "A late repeat undoes a newer change unless the update checks a version.",
  },
  {
    name: "Deduplication window",
    how: "The broker or the consumer remembers message ids for a fixed time and drops a repeated id. SQS FIFO queues use 5 minutes.",
    gives: "No duplicates inside the window.",
    misses: "Repeats after the window. A window on the broker doesn't stop redelivery.",
  },
  {
    name: "Idempotent producer",
    how: "The broker numbers each producer's sends and drops a retry it has already stored, as Kafka does per partition.",
    gives: "No duplicates from producer retries.",
    misses: "Consumer duplicates, and resends after a producer restart.",
  },
  {
    name: "Transactional consume and produce",
    how: "The consumer's input position and its output messages commit in one broker transaction. Readers set to read committed see only committed output.",
    gives: "Exactly-once processing inside the broker.",
    misses: "Effects outside the broker.",
  },
];

export const ORDERING: readonly { title: string; body: string }[] = [
  {
    title: "Where order holds",
    body: "Within one partition, one queue with one consumer, or one message group, and never across them. A key always maps to the same partition, so order holds per key.",
  },
  {
    title: "What breaks it",
    body: "Competing consumers on one queue. A redelivered or retried message landing behind later ones. Producer retries with several sends in flight. A change in partition count. Parallel work inside one consumer.",
  },
  {
    title: "Coping",
    body: "Messages carry the entity's version. A full-state message applies only if it is newer than the stored version; a change waits for the version before it.",
  },
];

export const CHOICES: readonly { when: string; use: string }[] = [
  { when: "A lost message is acceptable", use: "At most once" },
  { when: "The effect is idempotent", use: "At least once" },
  { when: "Effect in the consumer's database", use: "Inbox, same transaction" },
  { when: "Effect at another service", use: "Idempotency key" },
  { when: "Effect has no key (email, SMS)", use: "Record before sending to risk a loss, after to risk a repeat" },
  { when: "A change must publish a message", use: "Outbox" },
  { when: "Input and output in the broker", use: "Broker transactions" },
  { when: "Order matters per entity", use: "Key by entity, check versions" },
];
