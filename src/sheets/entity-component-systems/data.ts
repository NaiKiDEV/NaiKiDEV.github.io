export interface Named {
  name: string;
  text: string;
}

export const TERMS: readonly Named[] = [
  { name: "Entity", text: "An id with no data or behaviour of its own, where other engines use a GameObject or actor." },
  {
    name: "Entity id",
    text: "An index plus a generation that goes up each time the index is reused, so an id kept from before a despawn no longer matches and counts as stale.",
  },
  { name: "Component", text: "Plain data attached to an entity. Behaviour lives in systems." },
  { name: "Tag", text: "A component with no fields, used to mark entities for queries." },
  { name: "System", text: "A function that runs over every entity that has a given set of components." },
  { name: "World", text: "The container that owns entities, components and their storage." },
  {
    name: "Query",
    text: "The description of which entities a system runs over: required and excluded components, and change filters.",
  },
  { name: "Archetype", text: "A unique set of component types. Each entity is in the archetype of the ones it has." },
  { name: "Table", text: "One archetype's storage: a column per component, a row per entity. Fixed-size blocks of a table are chunks." },
  { name: "Sparse set", text: "Per component, a dense array of values and owning entities, plus a sparse array from entity index to dense position." },
  { name: "Structural change", text: "Spawning, despawning, adding or removing a component. Each adds, moves or removes entries in storage." },
  { name: "Command buffer", text: "A list of structural changes recorded during a system and applied later, at a sync point." },
  { name: "Sync point", text: "A point in the schedule where earlier systems have finished and command buffers apply." },
  { name: "Schedule", text: "The order systems run in each frame, including the sync points." },
  { name: "Access", text: "The components a system reads and writes, compared to find conflicts." },
];

export interface StorageRow {
  aspect: string;
  tables: string;
  sets: string;
}

export const STORAGE: readonly StorageRow[] = [
  {
    aspect: "Layout",
    tables: "A table per archetype; an entity's components share a row.",
    sets: "A set per component; an entity sits at a different slot in each.",
  },
  {
    aspect: "Iterating several components",
    tables: "Every row of a matching table qualifies, so columns are read in order.",
    sets: "Walks the smallest set and looks each entity up in the others, so reads scatter.",
  },
  { aspect: "Iterating one component", tables: "In order within each table that has it.", sets: "One dense array, in order." },
  {
    aspect: "Adding or removing a component",
    tables: "Copies every value to a row in another table and moves the last row into the gap.",
    sets: "Appends to one set, or swap-removes: the last entry fills the gap. Nothing else moves.",
  },
  { aspect: "Matching a query", tables: "Once per table, cached, extended when a table appears.", sets: "Per entity, on every iteration." },
  {
    aspect: "Memory",
    tables: "Many small tables when archetypes hold few entities each.",
    sets: "A sparse array per set up to the highest entity index, often paged.",
  },
  { aspect: "Fits", tables: "Components that stay for the entity's life and are read together.", sets: "Components added and removed often." },
];

export const HYBRIDS: readonly Named[] = [
  {
    name: "Storage per component",
    text: "Tables for most components, sparse sets for chosen ones. If the table layout leaves them out, adding one moves no row.",
  },
  {
    name: "Groups",
    text: "Sparse sets reordered so the entities with all of a chosen combination sit at the front of each, in the same order, and iterate like a table.",
  },
  { name: "Enabled flags", text: "A bit per entity and component that queries check, so switching a component off needs no move." },
];

export interface QueryForm {
  form: string;
  matches: string;
  note: string;
}

export const QUERY_FORMS: readonly QueryForm[] = [
  { form: "Required", matches: "Entities with every listed component.", note: "" },
  { form: "Excluded", matches: "Entities without the listed component.", note: "Decided per table in tables, per entity in sparse sets." },
  { form: "Optional", matches: "The component when present, nothing otherwise.", note: "Doesn't narrow the match." },
  { form: "Any of", matches: "Entities with at least one of the listed components.", note: "" },
  { form: "Added", matches: "Entities whose component was added since this system last ran.", note: "" },
  {
    form: "Changed",
    matches: "Entities whose component was written since this system last ran.",
    note: "Any write counts, even of the same value. Tracked per row, or per table or chunk, which also returns unchanged rows beside a changed one.",
  },
];

export interface Rule {
  rule: string;
  reason: string;
}

export const STRUCTURAL: readonly Rule[] = [
  {
    rule: "No structural change on storage a query is iterating.",
    reason: "A move or a swap-remove reorders the arrays under the loop: rows get skipped or visited twice, and references point at another entity's values.",
  },
  { rule: "Record structural changes in a command buffer.", reason: "It applies at a sync point, when no query is iterating." },
  { rule: "Writing values in place is allowed.", reason: "It changes no array's length or order." },
  {
    rule: "Buffered changes stay invisible until applied.",
    reason: "Queries see the entity as it was until the sync point.",
  },
  {
    rule: "A recorded spawn gets an id at once.",
    reason: "Later commands in the same buffer can use it; the entity has no components until the sync point.",
  },
  { rule: "Commands apply in the order recorded.", reason: "Buffers filled from several threads need a sort key, or thread timing sets the order." },
  { rule: "A target can be gone when its command applies.", reason: "An earlier command can despawn it; engines report an error or skip the command." },
  { rule: "Each sync point waits for running systems.", reason: "Fewer sync points leave more systems free to run together." },
];

export type Together = "yes" | "no" | "depends";

export interface Conflict {
  first: string;
  second: string;
  together: Together;
  note: string;
}

export const CONFLICTS: readonly Conflict[] = [
  { first: "Reads A", second: "Reads A", together: "yes", note: "" },
  { first: "Reads A", second: "Writes A", together: "no", note: "" },
  { first: "Writes A", second: "Writes A", together: "no", note: "" },
  { first: "Writes A", second: "Writes B", together: "yes", note: "" },
  {
    first: "Writes A, requires T",
    second: "Writes A, excludes T",
    together: "depends",
    note: "The queries never share an entity, but only a scheduler that compares filters sees it.",
  },
  { first: "Records into a command buffer", second: "Any", together: "yes", note: "Recording adds no conflict." },
  { first: "Changes structure directly", second: "Any", together: "no", note: "Needs the whole world." },
];

export const TOGETHER_LABEL: Record<Together, string> = {
  yes: "yes",
  no: "no",
  depends: "depends",
};

export const SCHEDULING: readonly string[] = [
  "Access is declared per component type, not per entity; only filters can show that two writers touch different entities.",
  "Conflicting systems need an explicit order, or the scheduler picks one that can change between runs.",
  "A system that must see another's buffered changes runs after it, with a sync point between them.",
  "Within one system, rows can be split across threads, each row going to one worker.",
];

export const FITS: readonly string[] = [
  "Many entities of the same shape, processed in column order every frame.",
  "Behaviour that changes as components are added and removed.",
  "Work across cores, since access shows what can run together.",
];

export const COSTS: readonly string[] = [
  "Following one entity means reading every system that matches it.",
  "Order between dependent systems is declared by hand.",
  "Structural changes take effect at the next sync point.",
  "References between entities are ids, which can go stale.",
  "For a few entities, the storage and queries are overhead.",
];

export type AspectId = "storage" | "id" | "deferral" | "applied";

export const ASPECTS: readonly { id: AspectId; label: string }[] = [
  { id: "storage", label: "Storage" },
  { id: "id", label: "Entity id" },
  { id: "deferral", label: "Structural changes in a system" },
  { id: "applied", label: "Where they apply" },
];

export interface Engine {
  name: string;
  version: string;
  cells: Record<AspectId, string>;
}

export const ENGINES: readonly Engine[] = [
  {
    name: "Bevy",
    version: "0.20",
    cells: {
      storage: "Tables by default, or a sparse set for chosen components. Archetypes that differ only in sparse-set components share a table.",
      id: "32-bit index, 32-bit generation.",
      deferral: "Queued with `Commands`. An exclusive system, which has the whole world, changes it directly.",
      applied: "Sync points inserted between ordered systems when the first has commands, and at the end of the schedule.",
    },
  },
  {
    name: "Flecs",
    version: "4.2",
    cells: {
      storage: "Tables; tags get no column. `Sparse` components live outside tables but still change the archetype; `DontFragment` ones don't.",
      id: "32-bit index, 16-bit generation and flag bits, in 64 bits.",
      deferral: "Systems run while the world is read-only and queue changes in a stage, a per-thread command queue.",
      applied: "Sync points inserted before a system that reads what earlier commands may write, else at the end of the frame.",
    },
  },
  {
    name: "EnTT",
    version: "4.0",
    cells: {
      storage: "A sparse set per component. Groups reorder the sets they own so a combination iterates packed.",
      id: "20-bit index, 12-bit generation (version); 32 and 32 in 64-bit ids.",
      deferral: "No command buffer. While iterating, creating is allowed, and so is removing components from or destroying the current entity, not others.",
      applied: "Where the caller applies them, typically after the loop.",
    },
  },
  {
    name: "Unity Entities",
    version: "7.1",
    cells: {
      storage: "Each archetype in 16 KiB chunks of up to 128 entities. Enableable components switch off without a structural change.",
      id: "An index and a generation (version).",
      deferral: "Not allowed in jobs. `EntityCommandBuffer` records them, with a sort key per command when recorded from parallel jobs.",
      applied: "At playback, usually by a system at the start or end of a group of systems. A direct change waits for all scheduled jobs.",
    },
  },
];
