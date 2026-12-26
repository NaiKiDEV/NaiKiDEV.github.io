import type { Cutaway } from "../kit/types";
import type { ShardingPreset } from "./preset";

export const cutaway: Cutaway<ShardingPreset> = {
  slug: "database-sharding",
  title: "Database sharding",
  summary: "How a database's rows are split across servers by a shard key, how queries find them, and what changes when the split does.",
  topics: ["databases"],
  order: 2,
  intro: [
    "Sharding, also called horizontal partitioning, splits the rows of a table across several database servers, so that together they store more data and take more writes than one server could. A shard is a server, or a replicated group of servers, that holds part of the rows. Which shard a row belongs to is decided by its shard key, one or more columns of the table.",
    "Sharded databases differ in how they get from a key's value to a shard: by ranges of the key, by a hash of it, or through a table that assigns a large number of small logical shards to servers. That choice and the choice of the key decide how evenly rows and writes are spread, how many shards a query has to ask, and how many rows move when a shard is added.",
    "The example is the orders table of a shop that sells tickets, where one customer, a travel company, places far more orders than any other.",
  ],
  visual: { label: "Router and shards" },
  sections: [
    {
      id: "what-sharding-splits",
      title: "What sharding splits",
      body: [
        "A single server limits how much a database can store, how many writes it can commit per second and how much of its data fits in memory. [[shards|Shards]] hold different rows, so every shard that's added raises all three limits. In exchange, no server has the whole table any more, and queries, constraints and transactions that one database handles by itself can now involve several.",
        "Two related techniques split something else. A replica is a copy of all the rows, kept up to date from a primary server. Replicas can serve reads and take over after a failure, but each of them stores every row and applies every write, so they don't raise the limit on either. Partitioning within one server splits a table into smaller physical tables. It helps queries that touch few partitions and makes old data cheap to drop, but the same server still does all the work. The three are often combined, with each shard replicated and its large tables partitioned.",
      ],
      preset: { key: "customer", placement: "modulo" },
    },
    {
      id: "shard-key-and-router",
      title: "The shard key and the router",
      body: [
        "The [[key|shard key]] is the column, or the columns, whose value decides where a row is stored. A router uses it to find the row again. It looks for conditions on the shard key in each query, works out [[asked|which shards]] can hold matching rows, sends the query to those and combines their answers. For this it needs the [[map|rule or table that maps keys to shards]], and all routers have to use the same version of it, because two routers that disagree would look for one row in different places.",
        "The [[router|router]] can be a library in the application, a proxy in front of the shards or part of the database. A library adds no network hop, but every application that uses the database has to include it. A proxy hides the shards from applications and is one more hop and one more component to run. MongoDB routes through separate mongos processes and Vitess, which shards MySQL, through its VTGate proxy. In Citus, an extension that shards PostgreSQL, a coordinator node rewrites each query into parts and runs them on the worker nodes.",
      ],
      preset: { key: "customer", placement: "modulo", request: "small" },
    },
    {
      id: "range-sharding",
      title: "Range sharding",
      body: [
        "Range sharding gives each shard a contiguous range of key values, so rows with neighbouring keys are stored together. A query for a range of the key reads only the [[asked|shards whose ranges overlap it]], and a query sorted by the key can read the ranges in order and stop once it has enough rows. The [[map|ranges]] are usually cut where the rows are, so that each holds a similar number of rows and not an equal span of values.",
        "The weakness is a key that only grows, such as a creation time or an increasing id. Every new row then has a larger key than all existing rows, so all inserts go to the [[last|last range]] while the other shards receive none. Splitting that range doesn't help for long, because the inserts continue at its upper end. Putting a column with many values in front of the time, such as the customer, spreads the inserts over the ranges and still keeps each customer's rows in time order.",
      ],
      preset: { key: "time", placement: "range", steps: ["write", "write", "write"], request: "dates" },
    },
    {
      id: "hash-sharding",
      title: "Hash sharding",
      body: [
        "Hash sharding applies a hash function to the key and places the row by the result. A good hash function gives neighbouring keys unrelated values, so even with a key that only grows, the [[fresh|new rows]] go to all shards in similar numbers. The function has to give the same result in every router and after every upgrade. Databases therefore use a fixed function. The string hashes built into languages such as C# and Python can change from one run of a program to the next, so they can't be used for placement.",
        "The cost is that a range of the key no longer maps to a shard. Its rows are scattered, so a query for a range has to [[asked|ask every shard]], while a lookup by an exact value still goes to one. Some databases offer both placements. MongoDB has ranged and hashed shard keys, and CockroachDB, which divides tables into ranges, has hash-sharded indexes for keys that grow in sequence.",
      ],
      preset: { key: "time", placement: "modulo", steps: ["write", "write", "write"], request: "dates" },
    },
    {
      id: "choosing-a-shard-key",
      title: "Choosing a shard key",
      body: [
        "How evenly a key can spread rows depends on its values. All rows with the same value are stored together, so a key can't fill more shards than it has distinct values, and a country column runs out early. One [[largest|very common value]] makes its shard larger than the others under any placement, even when the key has many values. A key that grows with time concentrates inserts under range sharding.",
        "Which queries contain the key matters as much. A query with a condition on the shard key goes to one shard or a few, and a query without one goes to all of them, so the key should be a column that the most frequent queries already filter by. In an application where each customer sees only their own data, that is usually the customer or tenant id. The value should also rarely or never change, because changing it means deleting the row from one shard and inserting it into another. I'd start from the list of queries and accept some unevenness if it keeps the frequent ones on one shard.",
      ],
      preset: { key: "customer", placement: "range", request: "small" },
    },
    {
      id: "queries-without-the-shard-key",
      title: "Queries without the shard key",
      body: [
        "When a query has no condition on the shard key, the router sends it to [[asked|every shard]] and merges the results, which is called scatter-gather. Sorting and limits are then applied twice. All of the final rows could come from one shard, so each shard sorts its rows and returns [[read|as many as the limit allows]], and the router merges the sorted lists and [[returned|keeps the first rows overall]]. An offset is added to the limit that the shards receive, because no shard knows how many of the skipped rows the others hold, so later pages cost more on every shard. An average can't be computed from the shards' averages, since the shards hold different numbers of rows, so each returns a sum and a count instead.",
        "A short query that runs on every shard uses capacity on all of them, so adding shards doesn't raise the number of such queries the database can serve. The response also waits for the slowest shard, and the more shards there are, the likelier it is that one of them is slow. Dean and Barroso give an example in The Tail at Scale (2013): if one response in 100 takes a second, a request that waits for 100 servers takes more than a second 63% of the time. That's acceptable for rare queries such as reports. A frequent query can get a second copy of the table sharded by its own column, an index that spans the shards, or a separate search or analytics store.",
      ],
      snippet: {
        lang: "sql",
        code: `-- the third page of 20 orders, as the application asks for it
SELECT id, placed_at FROM orders
ORDER BY placed_at DESC, id DESC LIMIT 20 OFFSET 40;

-- what each shard runs, before the router merges and skips 40
SELECT id, placed_at FROM orders
ORDER BY placed_at DESC, id DESC LIMIT 60;`,
      },
      preset: { key: "customer", placement: "modulo", request: "latest" },
    },
    {
      id: "hot-shards-and-hot-keys",
      title: "Hot shards and hot keys",
      body: [
        "A [[largest-shard|hot shard]] holds or receives more than the others and reaches its limits while they still have room. The usual causes are a growing key under range sharding, a key with too few values, and a hot key, a single value with far more rows or traffic than the rest, such as the [[largest|largest customer]]. Adding shards can move other keys away from a hot key, but it can't divide the hot key itself, because every placement by that key puts all its rows on one shard.",
        "When one server can carry the hot key, giving it a shard of its own keeps it from slowing the others down. Citus has a function that moves one tenant into a new shard, which can then be placed on its own node. A cache or replicas can take over reads of the key, which leaves the writes. When those alone are more than one shard can take, the key has to be split. That limit can be explicit, as in DynamoDB, where each partition is designed for at most 3,000 read units and 1,000 write units per second.",
      ],
      preset: { key: "customer", placement: "modulo", steps: ["write", "write", "write"] },
    },
    {
      id: "splitting-a-hot-key",
      title: "Splitting a hot key",
      body: [
        "A hot key is divided by making the shard key longer. Adding a second column with many values, such as the order id, or a short suffix computed from it turns one key into several, and [[map|each of them]] is placed separately. The [[largest|large customer's rows]] and writes are then spread over several shards. With only a few suffixes the spread is uneven, because hashing can put two of them on the same shard. Some databases divide a key without being told to: in a DynamoDB table without local secondary indexes, the items of one partition key value are split by their sort key when they outgrow a partition.",
        "Reads pay for the split. A query for all of the customer's rows looks up every suffix and merges the results, so it [[asked|asks several shards]] where it asked one before. A single row can be found directly only if its suffix can be computed from something the query knows, such as the order id. Splitting only the hot keys keeps other customers' reads on one shard, but the router or the application then needs a list of the split keys. A time column is a poor second column for spreading writes: with customer and month as a hashed key, all of a customer's new orders still go to one shard until the month ends.",
      ],
      preset: { key: "split", placement: "modulo", steps: ["write", "write", "write"], request: "large" },
    },
    {
      id: "related-tables",
      title: "Keeping related tables together",
      body: [
        "Tables that are queried together can use the same shard key and the same placement. If orders, payments and invoices are all sharded by customer, [[returned|everything that belongs to one customer]] is on one shard, and joins, foreign keys and transactions within that customer run there as they would in a single database. Citus calls this co-location. Every one of those tables needs the shard key as a column, including tables that would otherwise reach the customer only through a join.",
        "Tables that belong to no customer, such as countries or currencies, are needed on every shard. If they're small and rarely change, each shard can hold a full copy, which Citus and Vitess call a reference table. Joins with it stay on the shard, and each write to it has to reach every shard. Large tables can't be copied this way, and a row that links two of them, such as an order that links a customer to an event, is stored with only one. Queries from the other side ask every shard, or use a second copy sharded by the event.",
      ],
      preset: { key: "customer", placement: "logical", request: "large" },
    },
    {
      id: "unique-values-and-ids",
      title: "Unique values and ids",
      body: [
        "A unique index covers the rows of one shard. It guarantees uniqueness across the table only if it contains the shard key, because equal values are then always on the same shard. PostgreSQL has the same restriction for partitioned tables, and MongoDB a similar one for sharded collections. For any other column, a lookup has to [[asked|ask every shard]] or use a global secondary index, which is stored like a separate table sharded by the indexed column. Inserting a row then writes to two places. Doing that in one transaction makes inserts slower, and updating the index afterwards lets it fall behind. DynamoDB does the second: its global secondary indexes are updated asynchronously, and their keys don't have to be unique.",
        "New ids need care as well. Separate counters on each shard produce the same id more than once, and one shared counter makes every insert depend on it. A shared counter can reserve ids in blocks and hand them out from memory, as Vitess sequences do, so that the stored counter is updated only once per block. Random ids such as UUIDv4 need no coordination and have no order. UUIDv7 and Twitter's Snowflake ids begin with a timestamp and sort roughly by creation time, so sharding by ranges of them has the problem of a growing key. An id can also contain the number of its logical shard, and a lookup by id then goes to one shard.",
      ],
      preset: { key: "customer", placement: "logical", request: "id" },
    },
    {
      id: "transactions-across-shards",
      title: "Transactions across shards",
      body: [
        "A transaction that touches one shard commits as it would on any database. When it [[asked|changes rows on two]], one shard could commit and the other fail, so they have to agree on the outcome. In two-phase commit, a coordinator first asks each shard to prepare, which means storing its changes durably and promising that it can commit them. Once all have prepared, it tells them to commit. A prepared shard holds its locks until it learns the decision, so if the coordinator fails in between, those rows stay locked until it recovers. The extra round trips and longer locks make such transactions slower and conflicts more likely.",
        "Two-phase commit makes the change all or nothing, but a reader can still see one shard's part before the other's. Vitess documents this for its two-phase mode, and its default mode commits shard by shard without a guarantee that all of them succeed. A [saga](/blueprints/sagas/) avoids the shared transaction: each shard commits its own step, and later failures are corrected by compensating steps, so other requests can see the states in between. It's cheaper to choose the shard key so that changes which must be atomic have the same key value. What concurrent transactions on one shard can see of each other depends on its [isolation level](/sheets/isolation-levels/).",
      ],
      preset: { key: "customer", placement: "logical", request: "transfer" },
    },
    {
      id: "resharding",
      title: "Resharding",
      body: [
        "Adding a shard changes where some keys belong, and their rows have to move. The simplest hash placement divides the hash by the number of shards and uses the remainder, and adding a shard then moves most of the rows. When the number of shards grows from N to N + 1, only about one key in N + 1 keeps its place, and [[moved|the rest move]], most of them between shards that existed before. [Consistent hashing](/cutaways/consistent-hashing/) places keys so that only about as many rows move as the new shard should hold.",
        "Range sharding splits one range in two and moves one half to the new shard, and no other range is affected. Hash sharding can work in a similar way with a fixed number of logical shards, many more than there are servers. The hash picks a [[map|logical shard]], and a table says which server holds it. A new server takes over whole logical shards until it has its share. Redis Cluster has 16,384 hash slots, Citus creates 32 logical shards per table by default, and Notion chose 480 because that number can be divided evenly among many different numbers of servers. The number limits how many servers can be used and is hard to change later, and each logical shard adds some overhead, so it's chosen for the size the database is expected to reach.",
      ],
      snippet: {
        lang: "text",
        code: `hash    0  1  2  3  4  5  6  7  8  9 10 11 12 13 14 15 16 17 18 19
mod 4   0  1  2  3  0  1  2  3  0  1  2  3  0  1  2  3  0  1  2  3
mod 5   0  1  2  3  4  0  1  2  3  4  0  1  2  3  4  0  1  2  3  4
stays   x  x  x  x`,
      },
      preset: { key: "customer", placement: "modulo", steps: ["add"] },
    },
    {
      id: "moving-a-shard",
      title: "Moving a shard while it serves traffic",
      body: [
        "[[moved|A logical shard or a range]] is moved while applications keep reading and writing it. The target first copies the rows as they were at one moment, then applies the changes made since then, usually from the source's replication log, until it has almost caught up. Writes to that shard are held for a short time while the last changes are applied, and the [[map|routing table]] is switched to the target. Citus moves shards this way with PostgreSQL's logical replication and blocks writes only while it updates its metadata. MongoDB also copies a range, catches up on the changes and then updates the metadata.",
        "After the switch, a router with an old version of the table still sends requests to the previous location. A write accepted there would be lost, so the source has to refuse requests for rows it no longer owns, and the router then fetches the new table and tries again. Comparing source and target before the switch finds copying errors while they can still be corrected, and Vitess has a command that does this row by row. By default Vitess also replicates changes back to the source after the switch, so traffic can return to it without losing writes.",
      ],
      preset: { key: "customer", placement: "logical", steps: ["add"] },
    },
    {
      id: "when-to-shard",
      title: "When to shard",
      body: [
        "Sharding adds work to most later changes. New queries have to be checked against the shard key, schema changes and backups run on every shard, and some constraints and transactions are no longer available. Several cheaper steps can postpone it. Better indexes and a larger server help with most kinds of load. Replicas or a cache take reads off the primary, archiving old rows or partitioning large tables keeps the active part small, and a group of tables that is rarely joined with the rest can move to a database of its own.",
        "Those steps run out when the writes or the active data of one table no longer fit on one server, or when routine work such as backups, index builds and cleanup takes too long. Notion sharded its PostgreSQL database when vacuum, the process that reclaims space from old row versions, kept stalling, and Vitess recommends about 250 GB per MySQL server because small instances are easier to manage. I'd put the customer or tenant id in every table and in the frequent queries well before that, since it costs little in a single database and is hard to add later. Databases that place and move shards themselves, such as CockroachDB and DynamoDB, take over the operation, but the choice of key still decides which queries are cheap and where load concentrates.",
      ],
      preset: { key: "customer", placement: "logical", request: "small" },
    },
  ],
};
