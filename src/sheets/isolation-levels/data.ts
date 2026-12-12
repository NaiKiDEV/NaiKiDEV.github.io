export type AnomalyId = "dirty" | "nonrepeatable" | "read-skew" | "lost" | "phantom" | "write-skew";
export type Cell = "yes" | "no" | "partly";

export interface Anomaly {
  id: AnomalyId;
  name: string;
  text: string;
}

export interface Level {
  name: string;
  cells: Record<AnomalyId, Cell>;
}

export interface EngineCell {
  text: string;
  none?: boolean;
}

export interface Engine {
  name: string;
  defaultLevel: string;
}

export interface EngineRow {
  level: string;
  cells: readonly EngineCell[];
}

export interface Fix {
  name: string;
  sql?: string;
  note: string;
}

export interface Choice {
  when: string;
  use: string;
}

export interface Errors {
  engine: string;
  retry: string;
}

export const ANOMALIES: readonly Anomaly[] = [
  {
    id: "dirty",
    name: "Dirty read",
    text: "Reading a change that is not committed yet. If it rolls back, the reader acted on a value that never existed.",
  },
  {
    id: "nonrepeatable",
    name: "Non-repeatable read",
    text: "Reading a row twice and getting different values, because another transaction changed it and committed in between.",
  },
  {
    id: "read-skew",
    name: "Read skew",
    text: "Reading two related rows on either side of another transaction's commit, so the pair matches no committed state.",
  },
  {
    id: "lost",
    name: "Lost update",
    text: "Two transactions read a row and each write a value computed from it. The later write replaces the earlier one with no error.",
  },
  {
    id: "phantom",
    name: "Phantom",
    text: "Running a search twice and getting different rows, because another transaction added, removed or changed a match and committed.",
  },
  {
    id: "write-skew",
    name: "Write skew",
    text: "Two transactions check a rule against the same rows, then each change a different row. Each change keeps the rule alone; together they break it, as when each deactivates one of the last two active rows.",
  },
];

const row = (dirty: Cell, nonrepeatable: Cell, readSkew: Cell, lost: Cell, phantom: Cell, writeSkew: Cell): Record<AnomalyId, Cell> => ({
  dirty,
  nonrepeatable,
  "read-skew": readSkew,
  lost,
  phantom,
  "write-skew": writeSkew,
});

export const LEVELS: readonly Level[] = [
  { name: "Read uncommitted", cells: row("yes", "yes", "yes", "yes", "yes", "yes") },
  { name: "Read committed", cells: row("no", "yes", "yes", "yes", "yes", "yes") },
  { name: "Repeatable read", cells: row("no", "no", "no", "no", "yes", "no") },
  { name: "Snapshot", cells: row("no", "no", "no", "no", "partly", "yes") },
  { name: "Serializable", cells: row("no", "no", "no", "no", "no", "no") },
];

export const ENGINES: readonly Engine[] = [
  { name: "PostgreSQL", defaultLevel: "read committed" },
  { name: "MySQL InnoDB", defaultLevel: "repeatable read" },
  { name: "SQL Server", defaultLevel: "read committed" },
  { name: "Oracle", defaultLevel: "read committed" },
];

export const ENGINE_ROWS: readonly EngineRow[] = [
  {
    level: "Read uncommitted",
    cells: [
      { text: "Runs as read committed." },
      { text: "Plain reads may see uncommitted changes; otherwise read committed." },
      { text: "No shared locks, so uncommitted changes are visible. Same as NOLOCK." },
      { text: "Not available.", none: true },
    ],
  },
  {
    level: "Read committed",
    cells: [
      { text: "A snapshot per statement. An update that waited for a commit re-checks its WHERE on the new row." },
      { text: "A snapshot per plain read. Locking reads lock the rows found, not the gaps." },
      { text: "Shared locks, or with READ_COMMITTED_SNAPSHOT on (the Azure SQL Database default) a snapshot per statement." },
      { text: "A snapshot per statement." },
    ],
  },
  {
    level: "Repeatable read",
    cells: [
      { text: "Snapshot isolation: no phantoms; updating a row changed by a concurrent commit fails. Write skew possible." },
      { text: "Plain reads use one snapshot; locking reads and writes see the latest rows and never fail, so updates can be lost." },
      { text: "Shared locks held to commit; phantoms possible. Two transactions that read, then write a row deadlock." },
      { text: "Not available.", none: true },
    ],
  },
  {
    level: "Snapshot",
    cells: [
      { text: "No such level; repeatable read is snapshot isolation.", none: true },
      { text: "No such level.", none: true },
      { text: "Needs ALLOW_SNAPSHOT_ISOLATION on. Updating a row changed since the snapshot fails; write skew possible." },
      { text: "No such level; serializable is snapshot isolation.", none: true },
    ],
  },
  {
    level: "Serializable",
    cells: [
      { text: "Serializable snapshot isolation: reads don't block, and a transaction that might break serial order fails." },
      { text: "Plain SELECTs in a transaction run as SELECT ... FOR SHARE; conflicts become lock waits and deadlocks." },
      { text: "Shared and key-range locks held to commit: an insert into a range another transaction read waits." },
      { text: "Snapshot isolation: updating a row changed after the transaction began fails. Write skew possible." },
    ],
  },
];


export const FIXES: readonly Fix[] = [
  {
    name: "Atomic update",
    sql: "UPDATE account SET balance = balance - 30\nWHERE id = 1 AND balance >= 30;",
    note: "One statement, so no write fits between the read and the write; zero rows updated means the condition failed. Under snapshot isolation a concurrent change fails it.",
  },
  {
    name: "Locking read",
    sql: "SELECT balance FROM account WHERE id = 1 FOR UPDATE;",
    note: "Locks the row to commit; a second locking read or write waits. Stops write skew when both lock a shared parent row. SQL Server: WITH (UPDLOCK) after the table name.",
  },
  {
    name: "Version check",
    sql: "UPDATE item SET name = 'new', version = version + 1\nWHERE id = 1 AND version = 7;",
    note: "Zero rows updated means another write came first: reload and retry, or report a conflict. Holds no lock, so the read and the write can be separate requests.",
  },
  {
    name: "Constraint",
    sql: "CREATE UNIQUE INDEX item_owner_name ON item (owner_id, name);",
    note: "Holds at every level: a second insert of the same key waits for the first and fails if it commits, with 23505 in PostgreSQL, 1062 in MySQL, 2627 or 2601 in SQL Server, ORA-00001 in Oracle. CHECK covers rules within one row.",
  },
  {
    name: "Serializable with retries",
    sql: "SET TRANSACTION ISOLATION LEVEL SERIALIZABLE;",
    note: "Goes first in the transaction in PostgreSQL and Oracle, before START TRANSACTION in MySQL, and holds for the session in SQL Server. Stops every anomaly without naming the rule, except in Oracle, where it is snapshot isolation. On a serialization failure or deadlock, rerun the whole transaction, with no side effects such as email inside. Costs aborts under contention, and blocking in MySQL and SQL Server.",
  },
];

export const CHOICES: readonly Choice[] = [
  { when: "One row, value computable in SQL", use: "Atomic update" },
  { when: "One row, value computed in code", use: "Locking read" },
  { when: "Read and write in separate requests", use: "Version check" },
  { when: "At most one row per key", use: "Unique constraint" },
  { when: "A rule over several rows", use: "Lock a shared parent row, or serializable with retries" },
  { when: "Queries that must agree, as in a report", use: "Repeatable read; snapshot in SQL Server, read only in Oracle" },
];

export const ERRORS: readonly Errors[] = [
  { engine: "PostgreSQL", retry: "40001 serialization failure, 40P01 deadlock" },
  { engine: "MySQL InnoDB", retry: "1213 deadlock. 1205 lock wait timeout undoes only the statement" },
  { engine: "SQL Server", retry: "1205 deadlock, 3960 snapshot update conflict" },
  { engine: "Oracle", retry: "ORA-08177 serialization failure, ORA-00060 deadlock. Both undo only the statement" },
];
