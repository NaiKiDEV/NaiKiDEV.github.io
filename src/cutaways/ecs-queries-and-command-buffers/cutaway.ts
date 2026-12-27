import type { Cutaway } from "../kit/types";
import type { EcsPreset } from "../ecs/preset";

export const cutaway: Cutaway<EcsPreset> = {
  slug: "ecs-queries-and-command-buffers",
  title: "ECS queries and command buffers",
  summary: "How an ECS matches queries to entities, tracks changed components, and records structural changes in command buffers until a sync point applies them.",
  topics: ["games"],
  series: "ecs",
  order: 3,
  intro: [
    "In an entity component system (ECS), an entity is an id, a component is plain data attached to an entity, and a system is a function that runs every frame over the entities that have a given set of components. A query is a system's description of those entities: the components they must have, the components they must not have, and sometimes a filter on which components changed since the system last ran.",
    "While its query runs, a system can write component values in place, but it can't make a structural change (spawning or despawning an entity, or adding or removing a component), because such a change moves or removes entries in the storage the query is walking. The system records the change in a command buffer instead, and the world applies the buffer later at a sync point, a point in the frame where no system is running.",
    "The example is a top-down scene in which emitters spray sparks, sparks that are still hot set wandering units on fire, and burning units lose health.",
  ],
  visual: { label: "World, storage and schedule" },
  sections: [
    {
      id: "required-excluded-optional",
      title: "Required, excluded and optional components",
      body: [
        "A query matches an entity when the entity has every required component and none of the excluded ones. [[s:Ignite|The ignite system]], which sets units on fire, requires a position and health and excludes [[c:Burning|burning]], so a unit that is already on fire never reaches it and the system has no case to handle for it. When one query requires a component and another excludes it, the two divide entities between their systems with no overlap: every unit matches either the ignite system's query or [[s:Burn|the burn system]]'s, never both.",
        "An optional component doesn't narrow the match. The system gets the component for the entities that have it and nothing for the rest, instead of looking it up for each entity inside its loop. Some engines also offer an any-of form, which matches entities with at least one of the listed components. Storage is organised by the components entities have, so a query made only of exclusions or optional components has no required set to start from and has to consider every entity in the world.",
      ],
      preset: { frame: 180, step: 6, back: 1, select: "igniting", focus: "Ignite", show: "query" },
    },
    {
      id: "matching-tables",
      title: "Matching tables in archetype storage",
      body: [
        "Archetype storage keeps all entities with the same set of component types, called an archetype, in one table, with a column for each component that holds data and a row for each entity. Every row of a table has the same components, so a query is matched against the table's set of types once, and either every row qualifies or none does. [[s:Burn|The burn system]], which requires health and burning, walks the rows of the table of burning units in order and never looks at another table.",
        "Queries run every frame, but new tables are rare, because a program typically uses a limited set of component combinations and most of its tables exist soon after it starts. The world keeps a list of matching tables for each query, built once by checking every existing table. When a table appears for a set of types not seen before, the world checks it against every stored query and appends it to the lists it matches, so iteration never searches for tables. The cost moves to creating queries and tables, and to the memory the lists take. Bevy keeps such a list in each query's state. Flecs lets a query be cached or uncached, and recommends caching for queries evaluated every frame, as systems are, and no cache for queries created on the spot for a condition known only at runtime.",
      ],
      preset: { frame: 176, step: 8, back: 1, select: "burning", focus: "Burn", show: "query" },
    },
    {
      id: "sparse-sets",
      title: "Matching in sparse sets",
      body: [
        "Sparse-set storage has no tables. Each component type has its own set: a dense array of values together with the entity that owns each one, and a sparse array that maps each entity's index, the slot number in its id, to its position in the dense array. Nothing groups entities by their whole set of components, so a query is matched entity by entity, every time it runs.",
        "The query drives its loop from the smallest of its required sets, walks that set in order, and looks each entity up in the others: a read in the sparse array, then a check that the dense array holds that entity at that position. An excluded component is a lookup that has to fail. Starting from the smallest set bounds the work by the rarest component, so [[s:Burn|the burn system]] walks only the [[c:Burning|burning]] set and looks each entity up in the [[c:Health|health]] set. The lookups land at scattered positions, which is the cost compared with reading a table's rows in order. EnTT calls each set a pool and a query a view, and a view iterates the smallest pool among the components it requests.",
      ],
      preset: { frame: 176, step: 8, back: 1, select: "burning", storage: "sparse", focus: "Burn", show: "query" },
    },
    {
      id: "change-ticks",
      title: "Change ticks",
      body: [
        "Change detection lets a system skip entities whose data hasn't changed since it last ran. The world keeps a counter, the tick, that advances as systems run. Each write to a component stores the current tick beside the value, and each system remembers the tick of its last run. A changed filter on a component passes an entity whose stored tick is newer than that, so [[s:Flee|the flee system]], which turns a unit away when it gets hurt, runs only for units whose [[c:Health|health]] was written since its previous run.",
        "A tick records that a write happened, not that the value differs. Telling a new value from an old one would need a copy of the old value at every write, while recording the write needs only the tick. In Bevy, any mutable access to a component counts as a change and values aren't compared; an added component counts as changed as well, and a system's first run sees everything as changed because it has no earlier tick. A filter therefore pays off only on components that are written rarely. A [[c:Position|position]] written every frame is changed for every moving entity on every frame, so a filter on it skips nothing.",
      ],
      preset: { frame: 176, step: 8, select: "burning", show: "changes" },
    },
    {
      id: "change-granularity",
      title: "Tracking changes per entity or per table",
      body: [
        "A tick for every component of every entity says exactly which entities changed, but the filter has to read each matching entity's tick to find out, so the loop still visits every row when nothing changed. Bevy's documentation notes this for its changed filter, which iterates over every entity the query matches even when none of them changed.",
        "Tracking per table, or per chunk (a fixed-size block of a table), trades that precision for speed. Flecs keeps a change counter for each component in each table, and Unity's Entities package one for each component in each chunk, so a whole table or chunk that hasn't changed is skipped at once. A change to one entity marks its whole table or chunk, and the system then runs over the unchanged entities beside it as well. Unity also marks a chunk as changed whenever a system with write access to the component runs over it, whether or not that system changes anything, and Flecs does the same for a table that a query with write access iterates.",
      ],
      preset: { frame: 176, step: 9, back: 1, select: "burning", focus: "Flee", show: "changes" },
    },
    {
      id: "structural-changes",
      title: "Why structural changes wait",
      body: [
        "A query walks storage by position, row after row in a table or entry after entry in a set, and a structural change rearranges those positions. Adding a component copies the entity's row into another table and moves the table's last row into the gap; despawning, or removing an entry from a sparse set, fills the gap the same way. Midway through a loop, the entry moved into the gap would be skipped, since the loop has already passed that position, and an entity moved into a table the query hasn't reached yet would be visited twice. A spawn can also make an array grow and move to new memory while the loop is reading it.",
        "So the world refuses a structural change while a query is iterating, and the system [[commands|records it in a command buffer]] instead. Writing a value in place stays allowed, because it changes no array's length or order.",
        "Engines enforce the rule in different ways. In Bevy, systems queue changes as commands, and an exclusive system, which has the whole world to itself, can change it directly. Flecs runs systems while the world is read-only and queues their changes. EnTT has no command buffer; while a view is iterating, it allows creating entities in most cases, and removing components from or destroying the entity being visited, but not any other entity. Unity's Entities package doesn't allow structural changes in jobs, the units of work Unity schedules on worker threads; a job records them in an entity command buffer instead.",
      ],
      preset: { frame: 176, step: 3, back: 1, select: "cooling", focus: "Cool", show: "commands" },
    },
    {
      id: "command-order",
      title: "Order in a command buffer",
      body: [
        "A command buffer is a list of entries, each naming a change, its target entity, and the component and values involved, and the world applies them front to back. Order matters when commands touch the same entity: adding a component and then removing it leaves the entity without it, while removing it and then adding it leaves the entity with it. Applying in recorded order gives the result the system would have got by making the changes one after another once its loop had finished.",
        "When each system has its own buffer, the buffers need an order too. Applying them in a fixed order, such as the order of their systems in the schedule, keeps the result independent of which system finished first. A buffer filled from several threads at once has no single recording order, so it needs a key to sort by. Unity's Entities package takes a sort key with each command recorded from a parallel job and applies commands with smaller keys first. Bevy applies queued commands in sequence when a sync point runs.",
      ],
      preset: { frame: 176, step: 7, back: 1, select: "igniting", show: "commands" },
    },
    {
      id: "spawned-ids",
      title: "Ids for spawned entities",
      body: [
        "A system that records a spawn, such as [[s:Emit|the emit system]] spraying sparks, often needs the new entity's id at once, to record more commands for it or to store it in another component, such as a parent's list of children. The world can reserve the id when the spawn is recorded, taking a free id as any spawn would, and mark it as pending. Until the sync point the id is valid, but the entity has no components and no query matches it.",
        "The alternative is a placeholder that is valid only in commands of the same buffer and is replaced with the real id when the buffer is applied. A placeholder takes nothing from the world's free ids while systems run, but code outside the buffer can't use it. Bevy returns the new entity's id when the spawn is queued. Unity's Entities package returned placeholders in version 1.5, and in version 7.1 allocates the real entity when the command is recorded.",
      ],
      preset: { frame: 176, step: 1, back: 1, focus: "Emit", show: "ids" },
    },
    {
      id: "gone-targets",
      title: "Commands whose target is gone",
      body: [
        "Between recording and applying, a command's target can disappear. An earlier command, in the same buffer or in one applied before it, may despawn the entity, and the system that recorded the later command saw the entity alive, since nothing is applied until the sync point. An entity id pairs an index with a generation that goes up each time an entity at that index is despawned, so by the time the command runs, its id is [[id|stale]]: the generation stored for the index no longer matches.",
        "Applying such a command starts with the same generation check that any lookup makes, and then the engine either skips the command or reports an error. Skipping suits commands that only make sense for a live entity, such as removing a component from it, while an error catches logic that assumed the entity would still exist. In Bevy, a command queued for an entity that is despawned before it runs fails when applied, and the error goes to an error handler that the application can replace.",
      ],
      preset: { frame: 177, back: 1, select: "expiring", despawn: true, show: "commands" },
    },
    {
      id: "sync-points",
      title: "Sync points",
      body: [
        "A sync point is a step in the frame where no system is running and the world applies the command buffers recorded since the previous one, in a fixed order. Only then do queries see the new entities and the added or removed components, and stop seeing the despawned entities. Until the sync point, every system sees each entity as it was before the commands.",
        "Where the sync points sit decides when a change becomes visible. [[s:Burn|The burn system]] has to see the [[c:Burning|burning]] components that [[s:Ignite|the ignite system]] adds in the same frame, so a [[sync|sync point]] runs between the two; without it, a unit set on fire would start burning a frame later. Buffers that no system needs sooner wait for the sync point at the end of the frame. Each sync point also waits for every running system to finish before it applies anything, and no system runs while it does.",
      ],
      preset: { frame: 180, step: 8, back: 2, select: "igniting", focus: "Burn", show: "commands" },
    },
  ],
  related: [{ label: "ECS cheat sheet", href: "/sheets/entity-component-systems/" }],
};
