import type { Cutaway } from "../kit/types";
import type { ShaderPreset } from "../shaders/preset";
import { TEXTURE, WORKGROUP } from "./scene";
import { HIT, MISS, RAYGEN, TRAVERSAL } from "./shaders";

const files: ShaderPreset["files"] = [
  { id: "raygen", label: "raygen.wgsl", code: RAYGEN },
  { id: "hit", label: "hit.wgsl", code: HIT },
  { id: "miss", label: "miss.wgsl", code: MISS },
  { id: "traversal", label: "traversal.wgsl", code: TRAVERSAL, locked: true },
];

const scene: ShaderPreset["scene"] = {
  mesh: "screen",
  compute: { dispatch: [Math.ceil(TEXTURE[0] / WORKGROUP), Math.ceil(TEXTURE[1] / WORKGROUP), 1], texture: [TEXTURE[0], TEXTURE[1]] },
};

function preset(mark: string, pick: readonly [number, number], ray = 1): ShaderPreset {
  return { files, scene, mark, pick, time: 0, play: false, inspect: { ray } };
}

export const cutaway: Cutaway<ShaderPreset> = {
  slug: "ray-tracing-shaders",
  title: "Ray tracing shaders",
  summary: "The shader stages of a ray tracing pipeline, the acceleration structure that traversal searches, and how the shader binding table picks the shaders for each hit.",
  topics: ["graphics", "games"],
  series: "shaders",
  order: 5,
  intro: [
    "Ray tracing shaders run when a ray, a line from an origin in a direction, is traced through a scene. Direct3D 12 and Vulkan define six ray tracing stages: ray generation shaders start rays, intersection and any-hit shaders run while the GPU searches for the surfaces a ray crosses, a closest-hit or a miss shader runs when that search ends, and callable shaders run when another ray tracing shader calls them.",
    "Rasterization starts from a triangle and finds the pixels it covers. Tracing starts from a ray and finds the first surface along it, so a shader can ask what is visible from any point in any direction, which is what shadows and reflections need. The search itself is fixed-function: hardware walks an acceleration structure, a tree of boxes over the scene, and tests the ray against the boxes and triangles it reaches.",
    "WGSL has no ray tracing stages, so the code here writes each stage as a WGSL function, and a compute shader calls those functions where ray tracing hardware would invoke the stages.",
  ],
  visual: { label: "Render, shader code and ray inspector" },
  sections: [
    {
      id: "pipeline",
      title: "The ray tracing pipeline",
      body: [
        "A ray dispatch launches a grid of [[code:fn ray_gen|ray generation]] invocations, usually one per pixel. Each builds a ray, an origin and a direction with a minimum and a maximum distance, and traces it (TraceRay in HLSL, traceRayEXT in GLSL). The trace hands the ray to traversal, the fixed-function stage that walks the [[as:top,as:bottom|acceleration structure]] and tests the ray against boxes and triangles. Along the way, traversal runs an [[code:fn intersection|intersection shader]] for geometry it can't test itself and an [[code:fn any_hit|any-hit shader]] for surfaces that may let the ray through.",
        "When traversal ends, one more shader runs: [[code:fn closest_hit|closest-hit]] for the hit that was accepted, or [[code:fn miss|miss]] when nothing was. Both write their result into the payload, a structure the caller passes to the trace and reads back when the trace returns. Ray generation then uses that result, for example writing a colour to its pixel or tracing another ray from the point that was hit.",
      ],
      preset: preset("fn ray_gen", [0.44, 0.5]),
    },
    {
      id: "acceleration-structures",
      title: "Acceleration structures",
      body: [
        "Testing every ray against every triangle costs the number of rays times the number of triangles. An acceleration structure is a bounding volume hierarchy, a tree of axis-aligned boxes in which each box encloses everything below it. A ray that misses a box skips its whole subtree, so most rays test a small fraction of the scene's boxes and only the triangles in the leaves they reach.",
        "It has two levels. A [[as:bottom|bottom-level structure]] holds geometry: triangles, or boxes that stand in for custom shapes. A [[as:top|top-level structure]] holds instances, each a reference to a bottom-level structure with a transform, a mask and an offset into the shader binding table, so a mesh can appear many times while its triangles are stored once. The driver builds both levels from the application's buffers into a memory layout only the implementation reads. An update, a refit in Metal, moves the boxes of an existing tree to new vertex positions without changing its shape. It's much faster than a rebuild, but the tree traces worse the further the geometry moves from where it was built, and Direct3D's guidance is to rebuild the top level every frame.",
      ],
      preset: preset("fn traverse_instance", [0.29, 0.5]),
    },
    {
      id: "ray-generation",
      title: "Ray generation shaders",
      body: [
        "A ray generation shader is the entry point of a ray dispatch. The dispatch has a width, a height and a depth, and each invocation reads its [[code:launch_id|launch index]] and the launch size (DispatchRaysIndex and DispatchRaysDimensions in HLSL, gl_LaunchIDEXT and gl_LaunchSizeEXT in GLSL), turns them into a camera ray through its pixel and traces it. A ray dispatch has no render target, so the shader [[code:textureStore|writes its own output]], usually to a storage image.",
        "A [[code:trace_ray(|trace]] takes the ray, [[code:RAY_FLAG|flags]] that change how the search runs, an instance mask, two numbers that select hit groups in the shader binding table, the index of a miss shader, and the payload. Traversal skips every instance whose own mask shares no bit with the ray's, which lets a renderer leave, for example, particles out of shadow rays. A ray generation shader can trace any number of rays one after another and combine what their payloads bring back.",
      ],
      preset: preset("fn ray_gen", [0.865, 0.525]),
    },
    {
      id: "traversal",
      title: "Traversal and intersection shaders",
      body: [
        "Traversal starts at the root of the [[as:top|top level]] and tests the ray against each box it reaches. When the ray misses a box, the subtree below it is skipped; when it hits, traversal descends. In a bottom-level leaf, triangles get a built-in test that also produces the hit's barycentric coordinates. A hit within the ray's current interval becomes a candidate, and accepting it shortens the interval to the hit's distance, so everything farther away fails its tests from then on.",
        "Custom geometry, such as an analytic sphere, goes into a bottom-level structure as axis-aligned boxes, and traversal runs the hit group's [[code:fn intersection|intersection shader]] for each box the ray reaches. The shader computes where the ray meets its shape and [[code:report_hit|reports]] each hit with a distance and a hit kind, a small number that tells the hit shaders what was hit, from 0 to 127 in Direct3D 12 (ReportHit in HLSL, reportIntersectionEXT in GLSL). Implementations may run it for rays that miss the box, so the shader tests its shape itself, and every box costs a shader call where a triangle costs a hardware test.",
      ],
      preset: preset("fn intersection", [0.465, 0.5]),
    },
    {
      id: "any-hit",
      title: "Any-hit shaders",
      body: [
        "An [[code:fn any_hit|any-hit shader]] runs for each candidate hit on geometry that isn't opaque, before the hit is accepted. Its common use is alpha testing: a leaf or a fence is a few triangles with a texture whose alpha marks the holes, and the shader [[code:IGNORE_HIT|ignores the hit]] where alpha is low, so traversal carries on as if the triangle weren't there (IgnoreHit in HLSL, ignoreIntersectionEXT in GLSL). It can also accept the hit and end the search at once (AcceptHitAndEndSearch, terminateRayEXT).",
        "Traversal finds hits in no particular order, so an any-hit shader can run for a surface that a nearer hit later replaces, and it may run more than once for the same hit unless the geometry asks for at most one call. Each call runs shader code in the middle of traversal. Marking geometry opaque where it has no holes skips the shader, and flags on the instance or the ray can override what the geometry says.",
      ],
      preset: preset("fn any_hit", [0.765, 0.425]),
    },
    {
      id: "closest-hit-and-miss",
      title: "Closest-hit and miss shaders",
      body: [
        "When traversal ends with an accepted hit, the [[code:fn closest_hit|closest-hit shader]] runs once for it. That hit is the nearest one unless the search was ended early. The shader gets the hit's distance, the instance and primitive index, the barycentrics or the intersection shader's hit kind, and the ray in world and object space. From those it fetches what shading needs, such as vertex normals, texture coordinates and the material, and it returns its result in the payload.",
        "When nothing was accepted, the [[code:fn miss|miss shader]] the trace named runs instead, for example returning the sky's colour for a camera ray. The payload carries what those shaders produce back to the caller of the trace. Hit attributes, the values an intersection reports with a hit, are separate and small: Direct3D 12 allows at most 32 bytes, which holds the two barycentrics of a triangle hit.",
      ],
      preset: preset("fn closest_hit", [0.09, 0.5]),
    },
    {
      id: "secondary-rays",
      title: "Shadow rays, reflections and recursion",
      body: [
        "A [[ray:shadow|shadow ray]] goes from a shaded point toward the light and only has to find out whether anything is in the way. It's traced with flags that [[code:RAY_FLAG_ACCEPT_FIRST_HIT_AND_END_SEARCH|accept the first hit and end the search]] and skip the closest-hit shader, so traversal stops at the first blocker, and a [[code:fn shadow_miss|miss shader]] that marks the point as lit runs only when the way is clear. Any-hit shaders still run, which lets light through the holes of an alpha-tested surface. A reflection is a new ray from the hit point in the mirrored direction, shaded like a camera ray.",
        "Closest-hit and miss shaders may trace rays themselves, and each nested trace adds a level of recursion. A pipeline declares its maximum depth when it's created: Direct3D 12 accepts 0 to 31, Vulkan requires implementations to support at least 1, and tracing deeper than the declared depth isn't allowed (Direct3D 12 removes the device). Direct3D's guidance is to declare as low a depth as possible. A depth of 1 is enough when ray generation traces every bounce in a [[code:for (var bounce|loop]] and each hit returns what the next ray needs in the payload, which is how the code here works, because WGSL doesn't allow recursion.",
      ],
      preset: preset("RAY_FLAG_ACCEPT_FIRST_HIT_AND_END_SEARCH", [0.59, 0.5], 2),
    },
    {
      id: "binding-table",
      title: "The shader binding table",
      body: [
        "A ray tracing pipeline contains every shader a dispatch can run, and the shader binding table, a buffer the application fills, says which of them runs for which hit. Each record holds a shader identifier, a 32-byte handle the driver returns for a shader or a [[code:HIT_GROUPS|hit group]], followed by the application's own data for that record. A hit group is the set of shaders that runs for hits on one kind of geometry: an intersection shader for custom geometry, an any-hit shader and a closest-hit shader, each of them optional.",
        "Traversal finds a hit's record by adding three numbers: the ray contribution the trace passed, often called the ray type, the geometry's index in its bottom level times a stride the trace also passed, and an [[code:hit_group_offset|offset]] stored in the instance. With one record per ray type, the same geometry can run full shading for camera rays and only an alpha test for shadow rays. Miss shaders are chosen by the index the trace passes. Callable shaders have a table of their own: ray generation, closest-hit, miss and callable shaders call them by index (CallShader in HLSL, executeCallableEXT in GLSL), for example to run shading code chosen per material.",
      ],
      preset: preset("const HIT_GROUPS", [0.465, 0.5]),
    },
    {
      id: "ray-queries",
      title: "Inline ray tracing",
      body: [
        "Inline ray tracing, RayQuery in HLSL and ray queries in Vulkan, traces from any shader stage without a ray tracing pipeline. A fragment or compute shader starts a query, steps it through traversal in a loop and handles each candidate itself, committing the triangle and custom hits it accepts. There's no shader binding table and there are no hit shaders, so a shadow test in the fragment shader of an ordinary raster pipeline takes a few lines.",
        "With the pipeline, the implementation may repack threads at each trace call and schedule the shaders a trace starts. A query keeps all of that inside the calling invocation, which leaves the system less room to optimize, so performance depends on how similar the rays are among invocations that share one SIMD instruction stream. Metal has no ray generation, closest-hit or miss functions at all: a compute or fragment function calls an intersector or steps an intersection query and shades the result, and intersection functions handle alpha tests and custom shapes. I'd use a query for visibility tests from a raster pass, and the pipeline when hits need different materials' shaders.",
      ],
      preset: preset("fn trace_ray", [0.44, 0.5]),
    },
  ],
};
