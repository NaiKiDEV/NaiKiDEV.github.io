import type { Term } from "../types.ts";

const terms: readonly Term[] = [
  {
    id: "game-loop",
    term: "Game loop",
    text: "The loop that runs a game or real-time simulation: on each pass it handles pending input without blocking, updates the state and renders a frame. How far each update advances the state, by the measured [[delta-time|delta time]] or by a [[fixed-timestep|fixed timestep]], decides whether the results depend on the frame rate.",
    see: ["event-loop", "entity-component-system"],
  },
  {
    id: "delta-time",
    term: "Delta time",
    aka: ["dt", "frame time"],
    text: "The time elapsed since the previous frame, by which a [[game-loop|game loop]] scales each update so that movement and other rates are per second instead of per frame. Stepping physics by a varying delta time makes its results depend on the frame rate, so physics is often run on a [[fixed-timestep|fixed timestep]] instead.",
  },
  {
    id: "fixed-timestep",
    term: "Fixed timestep",
    aka: ["fixed time step", "fixed update"],
    text: "Advancing a simulation in steps of constant length: the [[game-loop|game loop]] adds each frame's elapsed time to an accumulator and runs as many whole steps as fit in it. Results then don't depend on the frame rate, and rendering interpolates between the last two states to stay smooth.",
    see: ["delta-time"],
  },
  {
    id: "entity-component-system",
    term: "Entity component system",
    aka: ["ECS"],
    text: "An architecture where an entity is only an id, components are plain data attached to it, and systems are functions run over every entity with a given set of components. Behaviour follows from which components an entity has, not from a class hierarchy, and components are usually stored in dense arrays that systems iterate in bulk.",
    see: ["archetype", "composition-over-inheritance", "game-loop"],
    pages: ["cutaway:entities-components-systems", "sheet:entity-component-systems"],
  },
  {
    id: "archetype",
    term: "Archetype",
    text: "In an [[entity-component-system|entity component system]], a unique combination of component types; every entity with exactly that combination is stored in the archetype's table, one column per component type and one row per entity. Iteration reads the columns of matching tables in order, while adding or removing a component moves the entity's values to another archetype's table.",
    see: ["sparse-set", "structural-change"],
    pages: ["cutaway:ecs-storage", "sheet:entity-component-systems"],
  },
  {
    id: "sparse-set",
    term: "Sparse set",
    text: "A structure for a set of integer ids: a dense array lists the members without gaps, and a sparse array indexed by id stores each member's position in the dense array. Lookup, insertion and removal take constant time and iteration reads only the dense array, so [[entity-component-system|entity component systems]] often keep one per component type.",
    see: ["archetype"],
    pages: ["cutaway:ecs-storage"],
  },
  {
    id: "structural-change",
    term: "Structural change",
    text: "In an [[entity-component-system|entity component system]], an operation that changes which entities exist or which components an entity has: spawning, despawning, or adding or removing a component. It can move entity data within storage, so most engines don't apply it while systems iterate and record it in a [[command-buffer|command buffer]] instead.",
    see: ["sync-point", "archetype"],
    pages: ["cutaway:ecs-queries-and-command-buffers"],
  },
  {
    id: "command-buffer",
    term: "Command buffer",
    aka: ["command queue", "entity command buffer"],
    text: "In an [[entity-component-system|entity component system]], a list of [[structural-change|structural changes]] recorded while systems run and applied later, in recorded order, at a [[sync-point|sync point]]. Systems can spawn, despawn, add and remove components without rearranging storage that queries are still iterating, and the changes take effect only after the sync point.",
    pages: ["cutaway:ecs-queries-and-command-buffers"],
  },
  {
    id: "sync-point",
    term: "Sync point",
    aka: ["synchronization point"],
    text: "In an [[entity-component-system|entity component system]] schedule, a point where every earlier system has finished and no later one has started, and recorded [[command-buffer|command buffers]] are applied so that later systems see the [[structural-change|structural changes]]. Each one is a barrier across all threads, which leaves cores idle until the slowest system before it finishes.",
    pages: ["cutaway:scheduling-ecs-systems"],
  },
  {
    id: "shader",
    term: "Shader",
    aka: ["vertex shader", "fragment shader", "pixel shader", "compute shader"],
    text: "A program the GPU runs at one stage of rendering, once per vertex, pixel or other element and many in parallel: a vertex shader positions each vertex, and a fragment shader (pixel shader in Direct3D) computes the colour of each pixel a triangle covers. Compute shaders run general-purpose work on the GPU outside the rendering pipeline.",
  },
  {
    id: "spatial-partitioning",
    term: "Spatial partitioning",
    aka: ["quadtree", "octree", "spatial hash", "k-d tree"],
    text: "Dividing space into regions and recording which objects lie in each, so a query such as finding neighbours or collision candidates checks only nearby regions instead of every object. Uniform grids and spatial hashes suit evenly spread objects of similar size, while quadtrees, octrees and k-d trees subdivide more finely where objects cluster.",
    see: ["index", "haversine-formula"],
  },
  {
    id: "halftone",
    term: "Halftone",
    aka: ["halftoning", "screening"],
    text: "Reproducing continuous tones with ink that is either present or absent, using dots whose share of each area sets the tone the eye sees from a distance. The classic form varies dot size on a regular grid, the screen, which colour printing rotates to a different angle for each ink to avoid moire.",
    pages: ["post:halftone-dots"],
  },
  {
    id: "haversine-formula",
    term: "Haversine formula",
    aka: ["great-circle distance", "haversine"],
    text: "A formula for the great-circle distance between two points on a sphere, the shortest path along its surface, from their latitudes and longitudes. It stays accurate for short distances, where the spherical law of cosines loses precision, but treating the Earth as a sphere can be off by up to about 0.5%.",
    see: ["spatial-partitioning"],
    pages: ["post:cities-within-a-radius"],
  },
];

export default terms;
