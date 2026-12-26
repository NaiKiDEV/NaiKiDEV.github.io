import type { Cutaway } from "../kit/types";
import type { HashPreset } from "./preset";

export const cutaway: Cutaway<HashPreset> = {
  slug: "consistent-hashing",
  title: "Consistent hashing",
  summary: "How keys are assigned to nodes so that adding or removing a node moves only the keys it has to.",
  topics: ["databases", "caching"],
  order: 3,
  intro: [
    "Consistent hashing computes which node a key belongs to, and most keys keep their node when the list of nodes changes. A node is whatever the keys are placed on, such as a cache server or a database shard. Every client that has the list computes the same node for a key, so nothing has to record where each key is.",
    "The methods differ in how evenly they spread the keys, how much each client stores, how long a lookup takes and which nodes can be removed. A hash ring places nodes and keys on a circle, rendezvous hashing scores every node for each key, and jump consistent hash works out a node number with no stored data. Many databases use a fixed number of slots and a small table instead.",
  ],
  visual: { label: "Keys and nodes" },
  sections: [
    {
      id: "placing-keys",
      title: "Placing keys on nodes",
      body: [
        "When data or cached results don't fit on one machine, each [[keys|key]] is placed on one of several nodes, and every client that reads or writes the key has to pick the same one. A table with the node of every key allows any placement, but it grows with the number of keys, has to be read before each request and has to be updated whenever a key moves.",
        "Placement by calculation replaces that table with a function of the key and the list of nodes. A hash function turns the key into a number that looks random but is always the same for the same key, and the number decides the node. When the hash spreads its values evenly, each node gets [[load|about the same number of keys]]. The main difference between the methods is how many existing keys change node when the list of nodes does.",
      ],
      preset: { method: "modulo", key: "user:1024" },
    },
    {
      id: "modulo",
      title: "Hash modulo N",
      body: [
        "The simplest calculation numbers the N nodes from 0 and takes the [[calc|remainder of the hash divided by N]] as the node's number. It spreads the keys evenly and needs only the list of nodes. The remainder depends on N, though, so a different number of nodes gives most keys a different result.",
        "When N grows by one, a key stays only if its hash has the same remainder for both numbers, which holds for one key in N + 1 on average. The other N/(N+1) of the keys [[moved|move]], although moving 1/(N+1) would give the new node an even share, and most of them move [[moves|between nodes that were there before]]. In a cache every moved key is a miss, so the database behind it suddenly receives most of the requests, and a store has to copy most of its data. Doubling the number of nodes is an exception: half the keys move, all of them to new nodes, which is the fewest an even split allows.",
      ],
      preset: { method: "modulo", change: { type: "add", node: "F" }, key: "user:1024" },
    },
    {
      id: "hash-ring",
      title: "The hash ring",
      body: [
        "A hash ring treats the range of the hash function as a circle, on which the largest value is followed by 0. Each node is hashed to a [[points|point]] on the circle, for example by its name, and each key is hashed to a position on the same circle. A key belongs to the node of the [[walk|first point clockwise from its position]], so a node owns the [[arcs|arc]] between the point before its own and its own.",
        "The positions depend only on the names, never on how many nodes there are. Changing the list of nodes adds or removes points and leaves every other point and every key where it was. The idea goes back to the 1997 paper by Karger and others that introduced consistent hashing, which was written for web caches.",
      ],
      preset: { method: "ring", points: 1, key: "user:1024" },
    },
    {
      id: "adding-and-removing",
      title: "Adding and removing a node",
      body: [
        "A new node's point splits one arc in two. The keys between the previous point and the new one [[moved|move to the new node]], and every other key keeps its node. No key moves between two nodes that were there both before and after, a property the 1997 paper calls monotonicity. When N nodes and a new one have random positions, the new node takes 1/(N+1) of the keys on average, which is what an even split would give it.",
        "Removing a node, or losing it, is the reverse. Its keys go to the next node clockwise, 1/N of all keys on average, and no other key moves. When the node returns under the same name, its point has the same position and it owns the same keys again, so a cache that kept its contents through a restart can still use them.",
      ],
      preset: { method: "ring", points: 1, change: { type: "add", node: "F" }, key: "user:1037" },
    },
    {
      id: "one-point",
      title: "One point per node",
      body: [
        "Random points don't divide a circle evenly. With N nodes, the largest arc is on average 1 + 1/2 + 1/3 and so on up to 1/N times the even share, which comes to almost three times for ten nodes. The node with that arc holds that many more [[load|keys]] and runs out of memory or capacity while the others have room, and a new node helps only the one whose arc it splits.",
        "Losing a node is uneven too. All of its keys go to [[moves|one other node]], the next one clockwise, which then carries the load of two. If that is more than it can take, it fails as well and passes everything on to the node after it. Points can be spaced evenly by hand for one set of nodes, but the next node added again splits only one arc, unless the existing points move too.",
      ],
      preset: { method: "ring", points: 1, change: { type: "remove", node: "E" }, key: "user:1012" },
    },
    {
      id: "virtual-nodes",
      title: "Virtual nodes",
      body: [
        "Giving each node many [[points|points]] on the ring addresses both problems. The points are called virtual nodes, or tokens in Cassandra, and a node owns the arcs of all its points. The arcs still differ in size, but their total differs less from node to node the more of them there are. The spread of [[load|keys per node]] narrows with the square root of the number of points, so four times as many points halve it.",
        "A lost node's arcs are scattered around the ring, and each goes to whichever node has the next point, so its keys are [[moves|shared among the remaining nodes]] instead of landing on one. A new node takes a little from every other node in the same way. The number of keys that move doesn't change, since it is still the keys of the node that was added or removed.",
      ],
      preset: { method: "ring", points: 100, change: { type: "remove", node: "E" }, key: "user:1003" },
    },
    {
      id: "lookup",
      title: "Lookup and the number of points",
      body: [
        "A client keeps the points in an array sorted by position. Looking up a key is a binary search for the first point at or after the key's hash, which wraps around to the first point in the array when there is none. The time grows with the logarithm of the number of points, and the array changes only when the list of nodes does.",
        "More points spread the keys better and cost memory in every client, time when the list changes and, in a store, more separate ranges to copy and check. Lamping and Veach measured by how much the nodes' shares typically deviate from the average: 32% with 10 points per node, 10% with 100 and 3% with 1,000. Systems usually use fewer than 1,000 per node: the ketama library for memcached uses 160 per server, Envoy makes the whole ring at least 1,024 entries by default, and Cassandra ships with 16 tokens per node and picks their positions by the load they would give instead of at random.",
      ],
      snippet: {
        lang: "ts",
        code: `function nodeFor(key: string): string {
  const hash = hash32(key);
  let low = 0;
  let high = points.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (points[middle].position < hash) low = middle + 1;
    else high = middle;
  }
  return points[low === points.length ? 0 : low].node;
}`,
      },
      preset: { method: "ring", points: 1000, key: "user:1024" },
    },
    {
      id: "weights",
      title: "Nodes of different sizes",
      body: [
        "Nodes don't always have the same capacity. On a ring, a node's weight sets how many points it gets, so a node with twice the weight has twice the points and owns [[even|twice the share]] of the keys on average. Rendezvous hashing can be weighted as well, by adjusting each score for the weight of its node. Jump consistent hash treats all nodes alike, so a larger machine has to appear as several numbered nodes.",
        "Changing a node's weight only adds or removes points of that node, so keys move only to it or away from it. A new node can therefore join with a low weight and be raised in steps while its cache fills. HAProxy supports this for its consistent method, where the weight of a running server can change, and not for its default, which rebuilds most of the mapping when the number of servers changes.",
      ],
      preset: { method: "ring", points: 100, large: "B", key: "user:1024" },
    },
    {
      id: "copies",
      title: "Copies on several nodes",
      body: [
        "A store keeps each key on several nodes, so that losing one doesn't lose data. On a ring the [[copies|copies]] go to the key's node and the next nodes clockwise. With virtual nodes, the next point often belongs to a node that already has a copy, so the walk skips it and continues until it has found enough different nodes. The Dynamo paper calls the result the key's preference list.",
        "When a node fails, the next node on the list already has its keys and can answer for them. Stores such as Cassandra can also skip nodes in the same rack or data centre as an earlier copy, because those tend to fail together. More virtual nodes make each node share its keys with more of the others, which spreads the work of recovery, but also means that more combinations of failed nodes hold every copy of some key. Cassandra's documentation gives this as a disadvantage of many tokens.",
      ],
      preset: { method: "ring", points: 10, copies: 3, key: "user:1003" },
    },
    {
      id: "bounded-loads",
      title: "Bounded loads",
      body: [
        "Consistent hashing with bounded loads, published by Mirrokni, Thorup and Zadimoghaddam, gives every node a [[limit|limit]], a fixed factor above the average load. A key whose node is full continues clockwise to the first node with room. No node can exceed the limit, even with few virtual nodes.",
        "In return, more keys move. Each change in the number of nodes changes the average and with it the limit, so some keys also [[moves|move between nodes that stayed]]. The closer the factor is to 1, the more keys move and the more nodes a lookup has to try. Load balancers apply the limit to requests in progress instead of stored keys. A request for a busy server then goes to another one, which may have to load the value first. HAProxy's documentation calls 1.25 to 2 times the average reasonable.",
      ],
      preset: { method: "ring", points: 10, limit: 1.25, change: { type: "add", node: "F" }, key: "user:2056" },
    },
    {
      id: "rendezvous",
      title: "Rendezvous hashing",
      body: [
        "Rendezvous hashing, which Thaler and Ravishankar published as highest random weight, needs no ring. The client hashes the key together with the name of each node, which gives every node a [[calc|score]] for that key, and the highest score wins. Removing a node doesn't change the scores of the others, so only its own keys move, each to the node with its next highest score, and they [[moves|spread evenly over all remaining nodes]]. A new node takes only the keys for which it scores highest.",
        "The spread is as even as the hash function makes it, with no virtual nodes to configure and nothing to store except the list of nodes, and the highest few scores give the nodes for several copies. A lookup computes one hash per node, so its time grows with the number of nodes. That is a small cost for tens of nodes and a large one for thousands, where a binary search on a ring takes far fewer steps.",
      ],
      preset: { method: "rendezvous", change: { type: "remove", node: "C" }, key: "user:1024" },
    },
    {
      id: "jump",
      title: "Jump consistent hash",
      body: [
        "Jump consistent hash, by Lamping and Veach (2014), turns a hash and the number of nodes into a node number, with nothing stored. It follows the key through the changes it would see if nodes were added one at a time. When the number grows from N to N + 1, the key has to move to the new node with probability 1/(N+1), and a random sequence that starts from the key's own hash decides. The function [[calc|jumps]] from one move directly to the next and returns the last one before it passes the number of nodes.",
        "The number of jumps grows with the logarithm of the number of nodes, and the keys spread more evenly than on a ring. The nodes are only numbers from 0 to N - 1, however, so the last one is the only one that can be added or removed. The authors recommend it for storage, where a failed shard is replaced by one of its replicas and keeps its number, and not for caches, where any server can disappear.",
      ],
      snippet: {
        lang: "ts",
        code: `function jump(hash: bigint, nodes: number): number {
  let node = 0;
  let next = 0;
  while (next < nodes) {
    node = next;
    hash = BigInt.asUintN(64, hash * 2862933555777941757n + 1n);
    next = Math.floor((node + 1) * (2 ** 31 / (Number(hash >> 33n) + 1)));
  }
  return node;
}`,
      },
      preset: { method: "jump", change: { type: "add", node: "F" }, key: "user:1024" },
    },
    {
      id: "slots",
      title: "Fixed slots and a table",
      body: [
        "Many databases put a small table between the hash and the nodes. The hash picks one of a fixed number of slots, many more than there are nodes, and the [[arcs|table]] says which node has each slot. A new node is given [[moved|some slots from every other node]], and all keys in a slot move together. Redis Cluster works this way, with 16,384 slots, and its documentation says that it doesn't use consistent hashing.",
        "The table can put any slot on any node, so slots can be moved to even out the load, which a pure calculation doesn't allow. In the Dynamo paper, equal partitions assigned through a table balanced the load better than random tokens. In return, every client needs the current table, and the nodes have to agree on it. A Redis node asked for a key in a slot that it doesn't have replies with the address of the node that does. The number of slots also limits the number of nodes, and a slot can't be divided when its keys outgrow one node.",
      ],
      preset: { method: "slots", change: { type: "add", node: "F" }, key: "user:1024" },
    },
    {
      id: "disagreement",
      title: "When clients disagree about the nodes",
      body: [
        "Clients compute the same node only when they have the same list of nodes, and a change to the list never reaches all of them at once. Until it does, two clients can pick different nodes for a key, but only for [[moved|the keys that the change moves]]. With modulo that is most keys, and with consistent hashing it is a small share. The 1997 paper lists this among its aims: caching that works without every client having a current view of the network.",
        "A cache tolerates the difference, because a client that asks the wrong node gets a miss and loads the value again. A value deleted or updated through one client can stay outdated on the node that another client still uses, so entries need an expiry time. A store can't treat a wrong node as a miss, because the key exists elsewhere. It has to copy the keys to their new node before that node answers for them, redirect or forward requests that arrive at the old one, and keep one list of nodes that all of them agree on.",
      ],
      preset: { method: "ring", points: 100, change: { type: "add", node: "F" }, key: "user:1024" },
    },
    {
      id: "hot-keys-and-ranges",
      title: "Hot keys and range queries",
      body: [
        "An even number of keys per node isn't an even load. All requests for [[hot|one key]] go to the same node, so a very popular key can overload a node that has no more keys than the others, and adding nodes doesn't divide it. Reads can be spread by keeping copies of the key on several nodes or in the clients, and a key that takes too many writes can be split into several keys whose values are combined when read.",
        "Hashing also separates keys that belong together. Consecutive keys, such as dates or increasing ids, land on [[range|unrelated positions]], so a query for a range has to ask every node. Stores that need ranges place keys in sorted order instead, or hash only the first part of a key, which keeps all keys with the same first part on one node. [Database sharding](/cutaways/database-sharding/) covers both.",
      ],
      preset: { method: "ring", points: 100, measure: "requests", key: "user:1433" },
    },
    {
      id: "choosing",
      title: "Choosing between them",
      body: [
        "Modulo is enough when the number of nodes never changes, or when losing the whole cache on a change is acceptable. A ring with virtual nodes suits caches and load balancers, where named servers come and go: lookups stay fast with many nodes, weights are easy, and established implementations exist. Rendezvous hashing suits the same cases with a more even spread and less to configure, as long as one hash per node and lookup is affordable.",
        "Jump consistent hash suits numbered shards that are only added or removed at the end. Slots with a table suit a store that already needs an agreed record of which node has what, because the table gives control over what moves and when. I'd use rendezvous hashing for a few dozen cache nodes, a ring when the client library already has one, and slots with a table for a database.",
      ],
      preset: { method: "rendezvous", change: { type: "add", node: "F" }, key: "user:1037" },
    },
  ],
};
