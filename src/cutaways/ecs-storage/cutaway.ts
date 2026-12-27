import type { Cutaway } from "../kit/types";
import type { EcsPreset } from "../ecs/preset";

const running: EcsPreset = { storage: "archetype", frame: 150, play: true, select: "healthy", show: "world" };

export const cutaway: Cutaway<EcsPreset> = {
  slug: "ecs-storage",
  title: "ECS storage: archetypes and sparse sets",
  summary: "How an ECS stores components in archetype tables or in sparse sets, what iterating and adding or removing components cost in each, and how engines combine the two.",
  topics: ["games"],
  series: "ecs",
  order: 2,
  intro: [
    "An entity component system (ECS) keeps its data in components, plain data attached to entities, which are ids with no data of their own. Systems, functions that run over every entity with a given set of components, read and write that data every frame. How the world, the container that owns all of it, lays components out in memory decides two costs: how fast systems can iterate them, and how much work it takes to add or remove a component at runtime.",
    "Most implementations use one of two layouts or a mix of them. Archetype storage groups entities by their exact set of component types and keeps each group in a table with a column per component. Systems read their components in order, but adding or removing a component moves the entity to another table. Sparse-set storage keeps a separate set for each component type, so adding or removing a component changes one set, but a system that reads several components has to look each entity up in several sets.",
    "The example is a top-down scene in which emitters spray sparks, and wandering units gain a burning component when a hot spark reaches them and lose it when the fire goes out.",
  ],
  visual: { label: "World, storage and schedule" },
  sections: [
    {
      id: "tables",
      title: "Archetypes and tables",
      body: [
        "An archetype is a unique set of component types, and every entity belongs to the archetype of exactly the components it has. Archetype storage gives each archetype a table with a column per component type and a row per entity. Each column is an array of one component's values, and the table keeps the [[id|entity ids]] in row order, so one entity's data sits at the same row in every column. A [[c:Hot|tag]], a component with no fields, gets no column but still belongs to the archetype, so entities with and without a tag live in different tables.",
        "The world keeps a map from each entity id to its table and row for lookups by id, but iteration doesn't use it. Every entity in a table has the same components, so a query, which names the components a system requires, matches whole tables. [[s:Move|A system that moves entities]] reads [[c:Velocity|velocity]] and writes [[c:Position|position]] in every row of every table that has both, going through each column from the first row to the last. CPU caches and hardware prefetchers handle that sequential access best, and no row needs a check of its own.",
      ],
      preset: { storage: "archetype", frame: 150, step: 5, back: 1, select: "unit", focus: "Move" },
    },
    {
      id: "moving-rows",
      title: "Moving a row between tables",
      body: [
        "Adding or removing a component is a structural change, a change to which entities exist or which components they have, and in archetype storage it moves the entity to another table. The world appends a row to the table of the new set, copies the entity's values into it, writes the new component and removes the old row. A unit that gains a [[c:Burning|burning]] component has its position, velocity, health and heading copied, and losing the component moves them again. A tag stores nothing, but adding or removing one moves the row all the same.",
        "Removing the old row would leave a gap that every later iteration would have to skip. Tables close it with a swap-remove: the last row is copied into the freed row, the table shrinks by one, and the world updates the moved entity's entry in the map. Despawning is the same swap-remove, and spawning appends a row. Rows therefore have no stable order, and a row number is valid only until the next structural change, which is why code that refers to an entity keeps its id.",
        "Finding the destination table is a lookup by the new set of types, and the first time a set occurs the world creates its table. An implementation can save the lookup with transition edges: each table remembers, per component type, the table reached by adding or removing that type. Bevy caches edges this way on each archetype, filled in as entities make each move for the first time.",
      ],
      preset: { storage: "archetype", frame: 161, step: 7, back: 1, select: "igniting" },
    },
    {
      id: "fragmentation",
      title: "Fragmentation and chunks",
      body: [
        "Every combination of components that occurs gets its own table, and each optional component or tag can double the number of combinations, since each existing one may appear with and without it. A world split into many tables of a few rows each is called fragmented: every table carries its own arrays, and each system's work breaks into one short loop per matching table. Bevy and Unity's Entities package keep every archetype until the world is destroyed, even after its last entity is gone.",
        "Some engines split each table into chunks, fixed-size blocks that each hold a run of rows with an array per component. Unity's Entities package uses chunks of 16 KiB with room for at most 128 entities. A table grows by adding a chunk instead of reallocating every column, a removal fills its gap from the end of the same chunk, and an emptied chunk is freed. Fragmentation costs more with chunks: an archetype with one entity still takes a whole chunk, and part-filled chunks mean more jumps between blocks of memory during iteration.",
      ],
      preset: { storage: "archetype", frame: 150, step: 3, back: 1, select: "spark", focus: "Cool" },
    },
    {
      id: "sparse-sets",
      title: "Sparse sets",
      body: [
        "Sparse-set storage keeps one set per component type, so an entity's components are spread over several sets. A set holds three arrays. The [[id|dense array]] lists the entities that have the component with no gaps, and the values array holds their values in the same order. The sparse array has a slot for each entity index, the number part of an entity id, and each slot holds that entity's position in the dense array. A tag's set has no values array.",
        "An entity id pairs its index with a generation, a counter raised each time the index is reused. Finding an entity's component takes two reads: the sparse array at the id's index gives a position, and the dense array at that position has to hold the same id, generation included. When it doesn't, the entity lacks the component, or the id is stale, left over from a despawned entity. Each set keeps its own order, so one entity sits at a different position in each set.",
        "The sparse array needs a slot for every index up to the highest one in the set, so its length follows that index rather than the size of the set, and for a rare component it is mostly empty. EnTT splits its sparse arrays into fixed-size pages and allocates a page only when an index in its range is first used, so an empty stretch costs one pointer per page.",
      ],
      preset: { storage: "sparse", frame: 150, select: "unit" },
    },
    {
      id: "sparse-changes",
      title: "Adding and removing in sparse sets",
      body: [
        "Adding a component appends the entity to that component's dense array, puts its values at the same position and records the position in the sparse array. Removing one is a swap-remove inside that set: the last entry moves into the freed position, and the moved entity's sparse slot is updated. No other set changes, so the cost doesn't depend on how many components the entity has. A unit that catches fire is appended to the [[c:Burning|burning]] set and stays put in all the others.",
        "Spawning appends the new entity to the set of each component it starts with, and despawning swap-removes it from each set that holds it. Dense positions change with every swap-remove, so, like row numbers in a table, they are valid only until the next structural change.",
      ],
      preset: { storage: "sparse", frame: 155, step: 7, back: 1, select: "igniting" },
    },
    {
      id: "iterating",
      title: "Iterating several components",
      body: [
        "Because each set has its own order, a system can't walk several dense arrays side by side the way it walks a table's columns. It walks one set, usually the smallest it requires, since no entity outside that set can match, and looks each entity up in every other required set. [[s:Burn|A burn system]] that requires [[c:Health|health]] and [[c:Burning|burning]] walks the burning set, which holds only the units on fire, and looks each one up in the health set.",
        "The walk reads one dense array in order. The lookups land wherever each entity sits in the other sets, so they read memory out of order and miss the cache more often than a pass over table columns. An entity that fails a lookup costs reads and yields nothing, which a table never pays, since every row of a matching table qualifies. Iterating a single component needs no lookups in either layout.",
      ],
      preset: { storage: "sparse", frame: 150, step: 8, back: 1, select: "burning", focus: "Burn" },
    },
    {
      id: "costs",
      title: "Iteration and structural change costs",
      body: [
        "The two layouts put their costs in opposite places. Tables make iteration cheap and each structural change a copy of a whole row, while sparse sets make structural changes cheap and add a lookup per entity for every extra component a system reads. Bevy's documentation describes its two storage types the same way: fast, cache-friendly iteration for tables, and fast adding and removing for sparse sets.",
        "Which cost matters depends on how often each operation happens. A component that stays on an entity for most of its life and is read every frame by systems over many entities favours tables, since it is iterated far more often than it moves. A component added and removed many times a second, such as a short status effect or a one-frame marker, favours sparse sets. So does a component that few entities have, which in archetype storage adds a table for every combination it appears in.",
      ],
      preset: running,
    },
    {
      id: "hybrids",
      title: "Hybrid storage",
      body: [
        "Several engines mix the two layouts. In Bevy, components live in tables unless declared to use a sparse set. Archetypes that differ only in sparse-set components share a table, so adding or removing such a component moves no row, and iterating it costs a lookup. In Flecs, sparse components live outside tables and don't move when the entity changes table, though adding one still changes the archetype. Components marked as non-fragmenting don't change it either, which keeps a rare component from creating a table for every combination it appears in.",
        "Groups start from sparse sets instead. EnTT stores every component in a sparse set, and a group takes ownership of the sets for a chosen combination of components. It rearranges them so the entities that have all of those components sit at the front of each set, in the same order, and iterating the group reads those front segments side by side with no lookups. In exchange, structural changes on owned components have to keep the arrangement, and the owned sets can't be sorted any other way.",
        "Enabled flags avoid the structural change altogether. In Unity's Entities package, an enableable component stays on the entity along with an enabled flag, and a query treats an entity whose component is disabled as if it didn't have it. Switching the flag changes no archetype and moves no data, but the component keeps its memory while off, and queries over it check the flag for each entity. Unity recommends them for state that changes often and unpredictably, and adding and removing for state that lasts many frames.",
      ],
      preset: running,
    },
    {
      id: "choosing",
      title: "Choosing between them",
      body: [
        "EnTT is built on sparse sets, Bevy and Flecs on tables, and Unity's Entities package on archetypes stored in chunks. With an engine that offers both, I'd keep tables as the default. I'd move a component to a sparse set or an enabled flag when it is added and removed often and read by few systems, since the moves it saves then outweigh the lookups it adds. To find those components, I'd count how often each one is added and removed per frame, and how many tables hold only a few rows.",
      ],
      preset: running,
    },
  ],
  related: [{ label: "ECS cheat sheet", href: "/sheets/entity-component-systems/" }],
};
