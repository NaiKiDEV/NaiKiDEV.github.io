import type { Cutaway } from "../kit/types";
import type { EcsPreset } from "../ecs/preset";

const running: EcsPreset = { frame: 150, play: true, panel: "schedule" };

export const cutaway: Cutaway<EcsPreset> = {
  slug: "scheduling-ecs-systems",
  title: "Scheduling ECS systems",
  summary: "How an entity component system orders its systems within a frame, works out which can run at the same time, and places the sync points where structural changes apply.",
  topics: ["games"],
  series: "ecs",
  order: 4,
  intro: [
    "An entity component system (ECS) keeps a program's state as entities, which are ids, and components, plain data attached to them. Its behaviour lives in systems, functions that each run over every entity with a given set of components. The schedule is the order the systems run in each frame. Each system declares its access, the components it reads and the ones it writes, and the scheduler uses those declarations to keep apart the systems that would interfere with each other and to let the rest run at the same time.",
    "Schedulers differ in how the order is stated, whether by the order systems are declared in, by constraints between systems or by groups that run in a fixed sequence. They also differ in where they find parallel work, either in separate systems that run at once or in one system whose entities are split across threads.",
    "The example is a top-down scene in which emitters spray sparks, hot sparks set wandering units on fire, and burning units lose health and change direction each time they're hurt.",
  ],
  visual: { label: "World, storage and schedule" },
  sections: [
    {
      id: "order",
      title: "Order within a frame",
      body: [
        "Each system runs once per frame, in the schedule's order. It sees what the systems before it wrote in this frame and what the systems after it wrote in the previous one, so the order decides whether a system works with this frame's data or the previous frame's. When [[s:Wander|a steering system]] sets a unit's velocity before [[s:Move|a movement system]] adds that velocity to the position, the unit moves along this frame's heading; in the opposite order it moves along the heading from the previous frame.",
        "Engines usually split the frame into stages that run in a fixed sequence, such as handling input, updating the game and preparing what gets drawn, and order systems within their stage. Bevy runs several schedules in sequence every frame, Flecs assigns each system to a phase, and Unity's Entities package nests systems in groups that update their children in a sorted order. Systems that have to advance by equal steps of simulated time, such as physics, often get a stage of their own on a [fixed timestep](/cutaways/fixed-timestep-game-loops/), which can run several times in one frame or not at all.",
      ],
      preset: { frame: 150, step: 5, select: "unit", panel: "schedule" },
    },
    {
      id: "access",
      title: "Access",
      body: [
        "A system's access is the set of component types it reads and the set it writes. The scheduler doesn't look inside a system's code, so the access is all it knows about what the system touches. Bevy derives the access from the types of a system's parameters, which keeps it from drifting away from what the code does. Where access is declared by hand, a write missing from the declaration lets the scheduler run two systems on the same data at once.",
        "Access is declared per component type, not per entity, because the scheduler decides before the systems run and can't know which entities each will visit. A query, the description of which entities a system runs over, can require or exclude a component without reading its values, and a component used only that way needs no access. Which entities have a component changes only through structural changes, meaning spawning, despawning, or adding or removing a component, and those are never applied while other systems run. [[s:Ignite|A system that sets units on fire]] can skip units that are already [[c:Burning|burning]] and still declare only a read of positions.",
      ],
      preset: { frame: 150, step: 6, select: "unit", focus: "Ignite", panel: "schedule" },
    },
    {
      id: "conflicts",
      title: "Conflicts",
      body: [
        "Two systems conflict when one writes a component that the other reads or writes, and the scheduler never runs conflicting systems at the same time. Two readers can share a component, because neither changes what the other sees. A reader and a writer can't, because the reader would get some rows before the write and some after it, depending on timing, and two writers can't, because each row would keep whichever value happened to be written last. [[s:Wander|A steering system]] conflicts with [[s:Move|a movement system]], which reads the velocity it writes, and with [[s:Flee|a system that turns units when they're hurt]], since both write the heading.",
        "The test compares component types, not entities, so two systems that write [[c:Health|health]] on two groups of entities that never overlap still conflict, unless the scheduler also compares query filters and sees that one requires a component the other excludes. Recording a structural change into a [[commands|command buffer]], a list of changes applied later at a [[sync|sync point]] where no system is running, adds no conflict, since recording touches no component data. Making the change directly conflicts with every other system, because it can move any entity's data, so a system that does it runs alone.",
      ],
      preset: { frame: 150, step: 2, select: "unit", focus: "Wander", panel: "schedule" },
    },
    {
      id: "ordering",
      title: "Ordering conflicting systems",
      body: [
        "A conflict tells the scheduler that two systems can't overlap, but not which of them goes first. That depends on what the systems are for, such as steering before movement, or [[s:Burn|damage]] before [[s:Flee|the system that reacts to it]]. When a conflicting pair has no stated order, the scheduler picks one, and the pick can differ from run to run, so the same input can give different results. Anything that depends on a run repeating exactly, such as a replay stored as recorded inputs or lockstep networking, needs every conflicting pair ordered.",
        "Flecs orders the systems in a phase by their entity ids, which in practice is the order they were declared in. Unity's Entities package sorts each group by attributes that place a system before or after another one in the same group. Bevy uses before and after constraints between systems or sets of systems, and can report every conflicting pair left without one as an ambiguity, a check that is off by default.",
        "Every constraint also takes away a chance to overlap, so ordering systems that don't conflict can lengthen the frame without making it any more correct. Bevy has weak forms of its constraints for this case, which order two systems only if they turn out to conflict.",
      ],
      preset: { frame: 150, step: 9, select: "burning", focus: "Flee", panel: "schedule" },
    },
    {
      id: "batches",
      title: "Batches",
      body: [
        "Systems that don't conflict can run at the same time on different cores. One way to find them is to split the schedule into [[batch|batches]]. Each system goes into the first batch after every earlier system it conflicts with, so no two systems in a batch conflict, and each batch starts once the one before it has finished. The longest chain of systems in which each conflicts with the one before it sets the fewest batches a frame can have, however many cores there are.",
        "A batch lasts as long as its slowest system, and the cores that finish early wait for it. Bevy's executor doesn't wait for whole batches. It starts a system as soon as every system ordered before it has finished and no running system conflicts with it, so a quick system doesn't wait for a slow one that it neither conflicts with nor follows.",
      ],
      preset: running,
      focus: ["batch"],
    },
    {
      id: "inside-a-system",
      title: "Parallel work inside a system",
      body: [
        "Parallel work can also come from a single system whose entities are split across threads. Each thread takes a share of the matching entities and every entity goes to exactly one thread, so the system's own writes never overlap. That keeps the cores busy when one heavy system fills most of the frame and has nothing to share a batch with. The system's code then has to be safe to run on several entities at once, so anything it shares beyond the entity's own components, such as a counter or a list it appends to, needs synchronising.",
        "Bevy runs systems that don't conflict at the same time and also lets a system iterate its query in parallel, which hands each matching entity to exactly one thread. Flecs runs a multithreaded system on every worker thread, divides its matched entities between them, and keeps each entity on the same thread until the next sync point. In Unity's Entities package, systems update one after another on the main thread and schedule jobs that run on worker threads; Unity makes each job wait for earlier ones based on the components their systems read and write, so jobs from systems that don't conflict can run at the same time.",
      ],
      preset: running,
    },
    {
      id: "sync-points",
      title: "Sync points",
      body: [
        "Structural changes can't be made while systems are iterating over the storage they would rearrange, so systems record them in [[commands|command buffers]], and the schedule applies the buffers at a [[sync|sync point]]. When a sync point starts, every system before it has finished and none after it has started, because applying a change can move any entity's data. Systems after a sync point see the changes recorded before it.",
        "A sync point costs more than the work of applying the commands, because it's a barrier across all cores. The last systems before it leave cores idle while they finish, and no system after it can start early to fill them. Unity's documentation describes a sync point as the main thread waiting for every job scheduled so far, and advises avoiding them. A schedule with one sync point at the end of the frame pays this once per frame, and every structural change then shows up in the next frame.",
      ],
      preset: { frame: 150, step: 7, select: "burning", panel: "schedule" },
    },
    {
      id: "seeing-changes",
      title: "Systems that need another system's changes",
      body: [
        "A system that has to see another system's structural changes in the same frame must run after it, with a sync point between them. A [[s:Burn|burn system]] that should damage a unit in the frame it catches fire needs the [[c:Burning|burning]] component that [[s:Ignite|the system that sets units on fire]] recorded, so a sync point goes between the two.",
        "A sync point in the middle of the frame splits it into parts that can't overlap, each with its own batches. A system after the sync point can't run alongside any system before it, even one it doesn't conflict with, and systems ordered after the burn system, such as [[s:Flee|one that reacts to the damage]], end up behind the sync point as well.",
      ],
      preset: { frame: 150, step: 8, select: "burning", focus: "Burn", panel: "schedule" },
    },
    {
      id: "placing",
      title: "Placing sync points",
      body: [
        "Instead of a sync point in the middle of the frame, a system can accept a frame of delay. If [[s:Burn|the burn system]] runs before the sync point, it sees a unit's burning component in the next frame instead of this one. The sync point in the middle is then no longer needed, and the burn system and the systems ordered after it can join earlier [[batch|batches]].",
        "Bevy inserts a sync point between two ordered systems when the first has commands, a setting that is on by default, and has forms of its before and after constraints that order two systems without inserting one. Flecs inserts one before a system that reads a component that earlier commands might have changed. It can't see which components a system's commands touch, so it lets a system's commands wait until the end of the frame unless the system is annotated with the components it writes.",
        "I'd start with one sync point at the end of the frame and add one in the middle of the frame only for a system that can't work with changes a frame old, since each added sync point is another wait across every core.",
      ],
      preset: { frame: 150, step: 3, sees: { Burn: [] }, select: "burning", focus: "Burn", panel: "schedule" },
    },
  ],
  related: [{ label: "ECS cheat sheet", href: "/sheets/entity-component-systems/" }],
};
