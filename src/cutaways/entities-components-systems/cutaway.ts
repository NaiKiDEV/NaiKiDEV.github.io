import type { Cutaway } from "../kit/types";
import type { EcsPreset } from "../ecs/preset";

export const cutaway: Cutaway<EcsPreset> = {
  slug: "entities-components-systems",
  title: "Entities, components and systems",
  summary: "What entities, components and systems are, how an entity's behaviour follows from its components, and where the model fits.",
  topics: ["games"],
  series: "ecs",
  order: 1,
  intro: [
    "An entity component system (ECS) is a way to structure software that updates many objects every frame, such as a game or a simulation. An entity is an id with no data or behaviour of its own. A component is plain data attached to an entity, and a system is a function that runs over every entity that has a given set of components. The world is the container that owns the entities, their components and the storage that holds them.",
    "The model differs from the usual alternatives in where behaviour lives. In a class hierarchy, an object's class fixes its data and its methods. In a component object model, such as GameObjects in Unity or actors in Unreal Engine, each component holds its own data and its own update code. In an ECS, components hold no code, and an entity is processed by every system whose required components it has.",
    "The example is a top-down scene in which emitters spray sparks, hot sparks set wandering units on fire, and burning units lose health until the fire goes out or they die.",
  ],
  visual: { label: "World, storage and schedule" },
  sections: [
    {
      id: "entities",
      title: "Entities",
      body: [
        "An entity is [[id|an id]], a number the world hands out when something is spawned. It has no fields and no methods. Whether it is a spark, a unit or an emitter depends only on which components are attached to it. The world keeps those components in its own storage rather than in an object the id points to.",
        "Keeping the entity down to an id lets the world lay out each type of component in whatever way makes iteration fastest. It also lets code refer to an entity with a small value that is cheap to copy and store. The cost is an extra lookup, because reaching an entity's data from its id goes through the world, which has to find where that entity's components are kept.",
      ],
      preset: { frame: 150, play: true, select: "healthy", show: "systems" },
    },
    {
      id: "components",
      title: "Components and tags",
      body: [
        "A component is plain data: a [[c:Position|position]] with two numbers, a [[c:Velocity|velocity]], a [[c:Health|health]] value. In most implementations an entity has at most one component of each type, and the set of types it has is all that separates one kind of entity from another. A unit, for instance, can be any entity with a position, a velocity, health and a [[c:Heading|heading]], and a spark any entity with a position, a velocity and a [[c:Lifetime|lifetime]].",
        "A tag is a component with no fields. It stores no values and records only that the entity has it, which is enough for a system to include or skip the entity. A [[c:Hot|hot]] tag marks the sparks that can still set something on fire.",
      ],
      preset: { frame: 150, select: "unit", show: "sets" },
    },
    {
      id: "systems",
      title: "Systems and queries",
      body: [
        "Each system has a query, the description of which entities it runs over: the components it requires, the components it excludes, and sometimes a filter on which components changed since the system last ran. [[s:Move|A system that moves entities]] queries for a position and a velocity, reads the velocity and writes the position, so it moves units and sparks alike without knowing which is which.",
        "This is how an ECS chooses behaviour by data instead of by class. A unit moves because it has a position and a velocity, and it loses health while it has a [[c:Burning|burning]] component because [[s:Burn|a burn system]] queries for health and burning.",
      ],
      preset: { frame: 150, step: 5, back: 1, select: "unit", focus: "Move", show: "systems" },
    },
    {
      id: "schedule",
      title: "The schedule",
      body: [
        "The systems run in a fixed order each frame, called the schedule, and each one declares its access: the components it reads and the ones it writes. Two systems conflict when one writes a component that the other reads or writes, because running them at the same time would make the result depend on timing. Systems that don't conflict can run at the same time, and the schedule groups them into [[batch|batches]].",
      ],
      preset: { frame: 151, back: 10, select: "unit", show: "schedule" },
    },
    {
      id: "adding-and-removing",
      title: "Adding and removing components",
      body: [
        "An entity changes what it does when a component is added or removed. When a hot spark reaches a unit, the unit gets a [[c:Burning|burning]] component and the burn system includes it from then on. When the fire runs out, the component is removed and the unit drops out of that system again. Its id stays the same throughout; only its set of components changes.",
        "Spawning, despawning, and adding or removing a component are structural changes, because they change which entities exist or which components an entity has, and so which queries match. They can also move data. Archetype storage, a common layout, keeps all entities with the same set of component types, called an archetype, in one table. The table has a column for each component that holds data and a row per entity, so adding a component moves the entity's row to the table for its new set.",
        "A system can't make a structural change while it is iterating, because the storage it is walking would change under it. It records the change in a [[commands|command buffer]] instead, a list of changes that the world applies later at a [[sync|sync point]], a point in the frame where no system is running.",
      ],
      preset: { frame: 161, step: 8, back: 2, select: "igniting", focus: "Burn", show: "tables" },
    },
    {
      id: "ids",
      title: "Entity ids and generations",
      body: [
        "Entities are spawned and despawned throughout a run, and the world reuses their ids so that ids stay small and can index straight into arrays. An entity id is therefore two numbers: an index, the slot the entity occupies, and a generation, the number of times that slot has been used before. Despawning an entity puts its index on a list of free slots and raises the generation for that index, so the next entity to take the slot gets the same index with a higher generation.",
        "An id kept after its entity was despawned is a [[id|stale id]]. Code keeps ids in many places, as a target, a parent or an owner, and the entity behind one can be despawned between two frames. A lookup catches this by comparing generations: the world finds the slot for the id's index and checks that the slot's current generation matches the id's. When it doesn't, the lookup fails instead of returning whichever entity took the slot.",
        "Bevy, Unity's Entities package, EnTT and Flecs all pair an index with a counter this way; Unity, EnTT and Flecs call the counter a version. The counter has a fixed number of bits, so a slot reused often enough wraps around and a very old id can match again; Bevy's documentation calls this rare but possible, and Bevy logs it when it happens.",
      ],
      preset: { frame: 150, pickAt: 110, live: true, select: "dying", show: "ids" },
    },
    {
      id: "class-hierarchies",
      title: "Compared with class hierarchies",
      body: [
        "In a class hierarchy, a unit is a class with a position, health and an update method, and a burning unit is a subclass that overrides the update. The class is fixed when the object is constructed. A unit that catches fire either needs a way to change class, which C#, Java and C++ don't offer, or carries a flag that its methods check. Combinations multiply the classes: a burning unit, a frozen unit, a unit that is both, and a crate that can burn but isn't a unit all need a place in one tree.",
        "In an ECS, being on fire is a [[c:Burning|component]], and anything with health can have it. The burn system doesn't know whether it is burning a unit or a crate, and a new combination needs no new type. The cost is that the type system no longer describes an entity. Nothing guarantees that a unit has health, so every system states in its query what it needs, and entities without it never reach the system.",
      ],
      preset: { frame: 150, play: true, select: "burning", show: "sets" },
    },
    {
      id: "component-objects",
      title: "Compared with components that hold behaviour",
      body: [
        "Unity's GameObjects and Unreal Engine's actors are also built from components, but there each component is an object with its own data and its own update code. Unity calls the update method of every enabled script component once per frame, and Unreal ticks each actor component that has ticking turned on. The engine visits each object and runs the update code of each of its components.",
        "An ECS moves the code out of the components and into systems, and each system handles all matching entities in one pass. Components of one type can then be stored together in arrays, so a system reads memory in order, which CPU caches handle well, instead of following a pointer to each object. The order of the work in a frame is set in one place, the schedule. The cost is that the code for one kind of thing is spread over several systems, and finding out what a unit does means finding every system whose query it matches.",
      ],
      preset: { frame: 150, step: 5, back: 1, select: "unit", focus: "Move", show: "tables" },
    },
    {
      id: "fit-and-cost",
      title: "Where an ECS fits",
      body: [
        "An ECS pays off when many entities share behaviour, are updated every frame, and gain or lose behaviour while the program runs. Units, projectiles, particles and effects in a game fit that description, and so do agents in a simulation and bodies in a physics step. Running one system over a whole set of entities keeps the work in tight loops over arrays, and a new behaviour is a new component and a new system, without changes to existing types.",
        "Where those conditions don't hold, it costs more than it gives. Code about one particular object, such as a menu or a scripted sequence, reads more naturally as plain code than as a query that matches one entity. Relationships, such as a parent and its children or a unit and its target, become ids that can go stale and have to be checked on every use. Structural changes wait for a sync point, so a change one system makes may not be visible to the next until the commands are applied. I'd use an ECS for the parts of a program that simulate many similar things, and plain objects for the rest.",
      ],
      preset: { frame: 150, play: true, select: "healthy", show: "systems" },
    },
  ],
  related: [{ label: "ECS cheat sheet", href: "/sheets/entity-component-systems/" }],
};
