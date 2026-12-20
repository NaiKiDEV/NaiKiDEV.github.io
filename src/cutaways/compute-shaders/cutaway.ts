import type { Cutaway } from "../kit/types";
import type { ShaderPreset } from "../shaders/preset";
import { ATOMIC, BLUR, DIVERGE, GRID, PARTICLES, RACE, REDUCE, SCAN, SHOW_PARTICLES, SHOW_TEXTURE, showBars } from "./shaders";

const files = (compute: string, draw: string): ShaderPreset["files"] => [
  { id: "compute", label: "compute.wgsl", code: compute },
  { id: "draw", label: "draw.wgsl", code: draw, locked: true },
];

const barPick = (bar: number, bars: number, gap: number): [number, number] => [0.08 + ((bar + (1 - gap) / 2) / bars) * 0.84, 0.5];

const counting = { pick: "bar", bars: { count: 16, gap: 0.2, per: "group" }, storage: "count", show: "memory" };

const blur: ShaderPreset = {
  files: files(BLUR, SHOW_TEXTURE),
  scene: { mesh: "screen", compute: { dispatch: [16, 16, 1], texture: [256, 256] } },
  mark: "workgroupBarrier",
  pick: [0.45, 0.42],
  inspect: { pick: "texel", storage: "texel", show: "memory" },
};

const scan: ShaderPreset = {
  files: files(SCAN, showBars(1024, 2400, 0)),
  scene: { mesh: "screen", compute: { dispatch: [4, 1, 1] } },
  mark: "while (offset",
  pick: barPick(300, 1024, 0),
  inspect: { pick: "bar", bars: { count: 1024, gap: 0, per: "invocation" }, storage: "scan", show: "memory" },
};

export const cutaway: Cutaway<ShaderPreset> = {
  slug: "compute-shaders",
  title: "Compute shaders",
  summary: "How a compute shader runs as a grid of workgroups, how its invocations share memory, synchronise and avoid races, and what games use it for.",
  topics: ["graphics", "games"],
  series: "shaders",
  order: 4,
  intro: [
    "A compute shader is a shader that runs outside the graphics pipeline. A dispatch starts it instead of a draw call, and it has no vertex input, no rasterizer and no render target, so it reads and writes buffers and textures directly. The GPU runs it many times in parallel, one invocation for each point of a grid whose size the dispatch sets, and the shader decides what each invocation works on.",
    "Games use compute shaders for work that is parallel over many elements but isn't drawing, such as simulating particles, culling objects, filtering images and summing or sorting large arrays. The results stay in GPU memory, where a later pass or draw reads them.",
    "The examples are a particle system, an image blur, a shared counter, and sums and scans over arrays.",
  ],
  visual: { label: "Render, compute shader code and workgroup inspector" },
  sections: [
    {
      id: "dispatch",
      title: "Dispatches, workgroups and ids",
      body: [
        "A dispatch launches a grid of [[workgroups|workgroups]] in up to three dimensions, given as the number of workgroups along x, y and z. Every workgroup holds the same number of invocations, the workgroup size, which the shader [[code:@workgroup_size|declares itself]] (`@workgroup_size` in WGSL, `[numthreads]` in HLSL, `local_size_x` and its siblings in GLSL). The two levels exist because a workgroup is the unit the GPU places on one of its compute cores, a streaming multiprocessor on NVIDIA hardware or a work group processor on AMD's RDNA GPUs. All invocations of a workgroup run on the same core, which is what lets them share memory and wait for each other, while separate workgroups may run on any core in any order.",
        "Each invocation receives [[ids|ids]] that place it in the grid. The local id is its position inside the workgroup, the workgroup id is the workgroup's position in the dispatch, and the global id is the workgroup id times the workgroup size plus the local id (`local_invocation_id`, `workgroup_id` and `global_invocation_id` in WGSL, `SV_GroupThreadID`, `SV_GroupID` and `SV_DispatchThreadID` in HLSL). The local index numbers the invocations of a workgroup from zero in one dimension (`local_invocation_index`, `SV_GroupIndex`). A dispatch launches only whole workgroups, so a job of n elements needs n divided by the workgroup size, rounded up, and the invocations past the end must [[code:return;|return]] before they read or write beyond the data.",
      ],
      preset: {
        files: files(GRID, SHOW_TEXTURE),
        scene: { mesh: "screen", compute: { dispatch: [8, 8, 1], texture: [60, 60] } },
        mark: "@compute",
        pick: [0.42, 0.36],
        inspect: { pick: "texel", storage: "texel" },
      },
    },
    {
      id: "storage",
      title: "Storage buffers and storage textures",
      body: [
        "A compute shader has no fixed outputs, so everything it produces goes into memory it can write. A storage buffer is a buffer that shaders read and write as typed data, often an [[code:array<Particle>|array of structs]] whose length comes from the size of the buffer bound to it (`var<storage, read_write>` in WGSL, `RWStructuredBuffer` in HLSL, a `buffer` block in GLSL). A storage texture is a texture written one texel (one of its pixels) at a time at integer coordinates, with no sampler and so no filtering (`texture_storage_2d` in WGSL, `RWTexture2D` in HLSL, an image such as `image2D` in GLSL).",
        "A particle system keeps each particle's position, velocity and age in a [[storage|storage buffer]]. Every frame, one invocation per particle [[code:var p = particles|reads its particle]], advances it by the time that passed since its last update, respawns it when its age runs out and writes it back. The draw reads the same buffer, one instance per particle, so particle data never travels between CPU and GPU memory. Respawning a dead particle in its own slot keeps the count fixed, while a system that emits a varying number of particles has to allocate slots, usually with an atomic counter.",
      ],
      preset: {
        files: files(PARTICLES, SHOW_PARTICLES),
        scene: { mesh: "quad", instances: 512, cull: "none", blend: "add", depthWrite: false, camera: { distance: 2.6, tilt: 0.3 }, compute: { dispatch: [8, 1, 1] } },
        mark: "@compute",
        inspect: { select: [37, 0, 0], storage: "particle", show: "storage" },
      },
    },
    {
      id: "workgroup-memory",
      title: "Workgroup memory and barriers",
      body: [
        "[[code:var<workgroup>,memory|Workgroup memory]] is a small block of memory shared by the invocations of one workgroup (`var<workgroup>` in WGSL, `groupshared` in HLSL, `shared` in GLSL, the `threadgroup` address space in Metal). It sits on the core that runs the workgroup, so reaching it is much faster than reaching buffers in GPU memory, and it's small: Direct3D 11 allows 32 KB per thread group, and Vulkan guarantees only 16 KB. Each workgroup has its own copy, which WGSL fills with zeros when it's created.",
        "A [[code:workgroupBarrier|barrier]] (`workgroupBarrier()` in WGSL, `GroupMemoryBarrierWithGroupSync()` in HLSL, `barrier()` in GLSL) holds every invocation of the workgroup until all of them reach it, and makes the writes to workgroup memory before it visible to the reads after it. Without one, an invocation could read a slot that another invocation hasn't written yet. Every invocation has to reach the same barrier, so WGSL accepts a barrier only in uniform control flow, outside any branch that some invocations skip, and a barrier never waits for other workgroups.",
      ],
      preset: blur,
    },
    {
      id: "image-filters",
      title: "Image filters with a shared tile",
      body: [
        "A blur averages a neighbourhood around every texel, so reading straight from the image fetches each source texel once for every output texel near it. A workgroup that covers a block of the output first copies that block, plus a border as wide as the blur radius, into a [[memory|tile]] in workgroup memory, with each invocation [[code:textureLoad|loading]] a few texels. After the barrier, every invocation reads its whole neighbourhood from the tile, and the image in GPU memory is read about once per workgroup.",
        "The border has a cost. Neighbouring workgroups load the same border texels again, a block of b by b texels with radius r needs a tile of b + 2r by b + 2r, and a larger tile leaves room for fewer workgroups on a core at the same time. A box or Gaussian blur is separable, so two passes, one along rows and one along columns, read 2(2r + 1) texels per output instead of (2r + 1) squared.",
      ],
      preset: blur,
    },
    {
      id: "races",
      title: "Races",
      body: [
        "A data race is two invocations accessing the same memory location with nothing ordering them, where at least one of the accesses is a write. The result then depends on which one runs first, and that changes from run to run. The usual case is a read, modify and write, such as [[code:count = count + 1u|adding one to a shared counter]]: two invocations read the same old value, both write that value plus one, and one of the increments is lost. With hundreds of invocations incrementing together, the [[storage|total]] they leave behind can be far below the number of invocations.",
        "WGSL treats a data race as a dynamic error, after which the program may not behave as the specification describes, and the Vulkan memory model requires applications to avoid them altogether. Removing a race means giving each invocation its own location, ordering the accesses with a barrier, or making the update atomic.",
      ],
      preset: {
        files: files(RACE, showBars(16, 256, 0.2)),
        scene: { mesh: "screen", compute: { dispatch: [16, 1, 1] } },
        mark: "count = count",
        pick: barPick(3, 16, 0.2),
        inspect: counting,
      },
    },
    {
      id: "atomics",
      title: "Atomics",
      body: [
        "An [[code:atomicAdd|atomic operation]] reads, changes and writes a memory location as one indivisible step, so concurrent updates to the same location are never lost (`atomicAdd` in WGSL and GLSL, `InterlockedAdd` in HLSL). WGSL's atomic types are `atomic<u32>` and `atomic<i32>`, and they live only in read-write storage buffers and workgroup memory. Each operation returns the value the location held before it, which turns a counter into an allocator: an invocation that adds one gets back a slot number that no other invocation receives.",
        "That is how a pass appends to a list without knowing in advance how many items it will produce, such as a culling pass writing out the objects that pass its visibility test, or an emitter taking slots for new particles. The order of the slots follows the order in which invocations reach the counter, so it differs from run to run. Every atomic on a location has to see the result of the one before it, so many invocations updating one counter wait on each other. Counting in workgroup memory first and adding each workgroup's total to the shared counter once cuts that to one update per workgroup.",
      ],
      preset: {
        files: files(ATOMIC, showBars(16, 256, 0.2)),
        scene: { mesh: "screen", compute: { dispatch: [16, 1, 1] } },
        mark: "atomicAdd",
        pick: barPick(3, 16, 0.2),
        inspect: counting,
      },
    },
    {
      id: "workgroup-size",
      title: "Choosing a workgroup size",
      body: [
        "The hardware runs a workgroup as subgroups, groups of lanes that execute one instruction stream together: 32 on NVIDIA hardware, 32 or 64 on AMD. The workgroup size works best as a multiple of the subgroup width, because a workgroup of 48 on 32-wide hardware fills one subgroup and leaves half of the second idle, and NVIDIA's guide asks for blocks whose size is a multiple of 32. I'd start at 64, which fills whole subgroups at both widths, and use 8 by 8 for work over an image, so that a workgroup covers a square block, as a shared tile needs. Direct3D 11 caps a thread group at 1,024 invocations; Vulkan reports its limit per device and Metal per pipeline.",
        "A core holds as many workgroups at once as its registers and workgroup memory allow, and when one subgroup waits for memory it switches to another that is ready. Occupancy is the number of subgroups resident on a core compared with the most it can hold; many registers or a large tile lower it, and it helps only when the shader waits on memory. Inside a subgroup, a [[code:if (index / 32u|branch]] that lanes take differently runs both sides one after the other. CUDA documents that a warp holds consecutive thread indices, so there a branch on the index in steps of 32 keeps each warp on one side while one on every other index splits them all; WGSL and Vulkan don't specify which invocations share a subgroup.",
      ],
      preset: {
        files: files(DIVERGE, SHOW_TEXTURE),
        scene: { mesh: "screen", compute: { dispatch: [32, 32, 1], texture: [256, 256] } },
        mark: "if (index / 32u",
        pick: [0.45, 0.42],
        inspect: { pick: "texel", storage: "texel", time: true },
      },
    },
    {
      id: "reductions",
      title: "Reductions",
      body: [
        "A reduction combines many values into one, such as a sum, a minimum or a maximum. Within a workgroup it runs as a tree in [[memory|workgroup memory]]: each invocation loads one value, then at every step the [[code:index < stride|first half of the remaining invocations]] adds in a value from the second half, with a barrier between steps so that each step reads the results of the one before. n values take log2(n) steps, and half of the invocations still working drop out at each one. The first invocation then writes the workgroup's [[storage|total]] to a storage buffer.",
        "One dispatch can't finish the job, because its workgroups can't wait for each other. The per-workgroup totals need a second dispatch, or each workgroup adds its total to one value with an atomic. Subgroup operations shorten the tree, since one instruction sums a value across a whole subgroup (`subgroupAdd` in WGSL with the subgroups extension, `WaveActiveSum` in HLSL from Shader Model 6.0, `subgroupAdd` in GLSL with GL_KHR_shader_subgroup_arithmetic, `simd_sum` in Metal), which leaves workgroup memory to combine one value per subgroup.",
      ],
      preset: {
        files: files(REDUCE, showBars(16, 2400, 0.2)),
        scene: { mesh: "screen", compute: { dispatch: [16, 1, 1] } },
        mark: "while (stride",
        pick: barPick(3, 16, 0.2),
        inspect: { pick: "bar", bars: { count: 16, gap: 0.2, per: "group" }, storage: "sum", show: "memory" },
      },
    },
    {
      id: "prefix-sums",
      title: "Prefix sums",
      body: [
        "A prefix sum, also called a scan, replaces each element with the sum of the elements up to it: inclusive if the sum counts the element itself, exclusive if it stops just before. The simplest parallel version runs in workgroup memory in log2(n) steps, and at each step every element adds the value [[code:index - offset|a fixed distance before it]], a distance that doubles each time. It needs [[code:workgroupBarrier|two barriers per step]], one so that no invocation overwrites a value before another has read it, and one so that every write lands before the next step reads. That version does about n times log2(n) additions; work-efficient versions bring it down to about 2n at the cost of twice as many steps.",
        "A scan turns counts into positions. Stream compaction keeps only the elements that pass a test by scanning a flag of 0 or 1 per element: each kept element's exclusive sum is its index in the output, and the last sum is the number kept. Unlike slots from an atomic counter, the output keeps the input's order. A scan longer than one workgroup runs in [[storage|blocks]]: each workgroup scans its own block, a second pass scans the block totals, and a third adds each block's offset to its elements.",
      ],
      preset: scan,
    },
    {
      id: "indirect",
      title: "Indirect dispatch",
      body: [
        "After a culling or compaction pass, the number of items it produced is in GPU memory and the CPU doesn't know it. Reading it back means waiting for the GPU to finish that pass, so the next dispatch takes its workgroup counts from a buffer instead: an indirect dispatch (`vkCmdDispatchIndirect` in Vulkan, `ExecuteIndirect` with a dispatch argument in Direct3D 12, `dispatchThreadgroups` with an indirect buffer in Metal). A pass that knows the count, often a single invocation, writes the three workgroup counts, rounded up from the count, and the dispatch reads them when it executes.",
        "Indirect draws read their vertex and instance counts from a buffer in the same way. Together they let the GPU set its own workload: a compute pass tests every object against the view, compacts the visible ones into a list and writes the draw arguments, and the draw that follows reads them, so the CPU records the same commands every frame whatever ends up visible.",
      ],
      preset: scan,
    },
  ],
};
