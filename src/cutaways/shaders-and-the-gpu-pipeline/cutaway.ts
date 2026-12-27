import type { Cutaway } from "../kit/types.ts";
import type { ShaderPreset } from "../shaders/preset.ts";
import { BASE, COMPUTED, DIVERGENT, GLASS, UV } from "./shaders.ts";

const file = (code: string): ShaderPreset["files"] => [{ id: "ring", label: "ring.wgsl", code }];

const camera = { distance: 2.5 };

const still: ShaderPreset = { files: file(BASE), stage: "fragment", pick: [0.34, 0.4], time: 0, scene: { camera } };

export const cutaway: Cutaway<ShaderPreset> = {
  slug: "shaders-and-the-gpu-pipeline",
  title: "Shaders and the GPU pipeline",
  summary: "What a shader is, the stages a draw passes through from vertex data to pixels, and how shaders get their inputs, run on the GPU and are built into pipelines.",
  topics: ["graphics", "games"],
  series: "shaders",
  order: 1,
  intro: [
    "A shader is a program that the GPU runs many times in parallel, once for each element of a large set: each vertex of a mesh, each fragment a triangle covers, or each item of a compute job. One run is called an invocation. Every invocation executes the same code on its own element's inputs, and all invocations of a draw share the same read-only data, such as the camera's matrices.",
    "The GPU pipeline is the fixed sequence of stages that turns vertex data into pixels. Some stages run shaders and are programmable. The others are fixed-function hardware, which a program configures but doesn't write.",
    "The example draws a textured ring from one vertex buffer, one uniform buffer, one texture and one sampler.",
  ],
  visual: { label: "Drawing of the frame at each pipeline stage, values of the picked pixel, and shader code" },
  sections: [
    {
      id: "invocations",
      title: "Invocations",
      body: [
        "A [[stage:vertex|vertex shader]] runs once per vertex, and a [[stage:fragment|fragment shader]] runs once per fragment, the data for one pixel that a triangle covers. Each invocation receives its own inputs, computes its outputs and ends. It can't rely on anything another invocation of the same stage produced, because nothing guarantees the other one has run yet: the GPU starts invocations in whatever order and grouping keeps its cores busy, and that freedom is what lets it run thousands of them at once.",
        "A shader is written for one element and returns that element's result, so it has no loop over vertices or pixels. A vertex shader returns the vertex's position in clip space, a four-component position that later stages divide by its last component to place it on screen (`@builtin(position)` in WGSL, `SV_Position` in HLSL, `gl_Position` in GLSL), plus any values the fragment shader needs. A fragment shader returns a colour for each render target, the texture the draw writes into.",
      ],
      preset: { ...still, inspect: { layout: "order" } },
    },
    {
      id: "stages",
      title: "From vertex data to pixels",
      body: [
        "A draw passes through the stages in a fixed order. [[stage:input|Input assembly]] reads each vertex's attributes from vertex buffers, following a layout that says where each attribute sits and in what format. The [[stage:vertex|vertex shader]] turns them into a clip-space position and other outputs. [[stage:primitive|Primitive assembly]] groups the vertices into triangles, clips them against the visible volume and drops the ones facing away. [[stage:raster|Rasterization]] tests a sample point in each pixel, usually its centre, and produces a fragment for every pixel whose sample point lies inside the triangle, with the vertex outputs interpolated to that point.",
        "The [[stage:fragment|fragment shader]] computes each fragment's colour. The [[stage:depth|depth and stencil tests]] compare the fragment with what the pixel already holds and drop it if it's hidden, [[stage:blend|blending]] combines the colour that survives with the stored one, and the result lands in the [[stage:target|render target]]. Only the two shader stages are programmable in this pipeline. Direct3D 12 and Vulkan add optional tessellation and geometry shader stages before rasterization, and Direct3D 12, Vulkan and Metal also support mesh shaders as another way to produce the triangles.",
      ],
      preset: { ...still, stage: "target", inspect: { run: true } },
    },
    {
      id: "fixed-function",
      title: "Fixed-function stages",
      body: [
        "The stages without shaders are configured, not programmed. Their configuration is state on the pipeline: the primitive topology, which winding order counts as front-facing and which facing is culled, the depth comparison and whether depth is written, the stencil operations, the blend equation and the formats of the render targets. Changing one of them normally means switching to another pipeline. Vulkan lets selected parts of this state be set per draw instead, and Direct3D 12 sets a few values, such as the viewport and the stencil reference, on the command list.",
        "[[stage:primitive|Culling]] decides a triangle's facing from the order its vertices appear on screen, clockwise or counterclockwise. A closed mesh never shows its back faces, so dropping them saves rasterizing about half of its triangles, while an open or translucent mesh needs culling off. Clipping cuts away the parts of a triangle outside the clip volume, where x and y lie between -w and w (w being the position's fourth component), and z lies between 0 and w in Direct3D, Metal and Vulkan or between -w and w in OpenGL by default.",
      ],
      preset: { ...still, stage: "primitive" },
    },
    {
      id: "inputs",
      title: "Inputs per invocation and uniform data",
      body: [
        "A shader reads two kinds of input. Per-invocation inputs differ for every element. A vertex shader gets its vertex's attributes, matched to the vertex layout by location (`@location` in WGSL, `layout(location = n)` in GLSL, a semantic name such as TEXCOORD0 in HLSL), and a fragment shader gets the vertex outputs [[stage:raster|interpolated]] across the triangle to its pixel. Interpolation is perspective-correct by default, so a texture stays straight on a surface seen at an angle. A value that must not blend between vertices, such as an id, is marked flat.",
        "[[code:frame.|Uniform data]] is the same for every invocation of a draw: the camera and model matrices, the light direction, the time. It sits in a uniform buffer (a constant buffer in HLSL, a uniform block in GLSL) that shaders can read but not write, and it changes between draws, never during one. Keeping per-draw values there instead of in every vertex keeps the vertex data small and lets one mesh be drawn many times with different matrices.",
      ],
      preset: { ...still, files: file(UV), stage: "raster", mark: "struct VertexOut", inspect: { layout: "corners" } },
    },
    {
      id: "resources",
      title: "Buffers, textures and samplers",
      body: [
        "Shaders read memory through resources bound to the draw. A buffer is a range of bytes that the shader reads as typed values, such as vertex buffers, uniform buffers and storage buffers, which a shader can also write. A texture is an image with a size, a pixel format and often mipmaps, smaller copies used at a distance. A sampler holds how a texture is read: the filter that blends neighbouring texels (the texture's pixels), what happens to coordinates outside 0 to 1 (repeat, clamp or mirror), and how a mip level is chosen.",
        "WGSL and HLSL treat textures and samplers as separate objects, so one sampler can serve many textures. OpenGL's GLSL combines both in one sampler2D, and GLSL for Vulkan allows either form. Each resource has a [[code:@binding|binding slot]] that the pipeline's layout agrees on: `@group` and `@binding` in WGSL, a register and space in HLSL, a set and binding in GLSL for Vulkan. Plain [[code:textureSample|sampling]] chooses the mip level from how fast the texture coordinates change between neighbouring fragments, so WGSL allows it only in fragment shaders, and other stages pass the level explicitly.",
      ],
      preset: { ...still, mark: "fn fs_main", inspect: { layout: "resources" } },
    },
    {
      id: "depth",
      title: "Depth and stencil tests",
      body: [
        "The depth buffer keeps, for every pixel, the depth of the nearest fragment drawn so far. The [[stage:depth|depth test]] compares each new fragment's depth with it. With the usual less-than comparison, a fragment behind the stored surface is dropped, and a nearer one passes and writes its own depth. Opaque objects can then be drawn in any order and still hide each other correctly, at the cost of shading fragments that a nearer triangle covers later.",
        "The stencil buffer holds a small integer per pixel. The stencil test compares it with a reference value, and the pipeline sets what happens to it when the stencil or depth test passes or fails, such as keeping, replacing or incrementing it. Drawing a shape into the stencil buffer first and testing against it later restricts drawing to that shape, such as the outline of a mirror. Both tests are defined to run after the fragment shader, because the shader can discard a fragment or write its own depth. When it does neither and writes no other memory, the GPU may run them first and skip shading the fragments that would fail; HLSL's `[earlydepthstencil]` attribute forces that order.",
      ],
      preset: { ...still, stage: "depth", pick: [0.42, 0.42], time: 5.8 },
    },
    {
      id: "blending",
      title: "Blending",
      body: [
        "[[stage:blend|Blending]] combines a fragment's colour with the colour already in the render target, using an equation set on the pipeline: a factor for the new colour, a factor for the stored one, and an operation between them. With blending off, the fragment replaces the pixel. Alpha blending multiplies the new colour by its alpha and the stored colour by one minus that alpha, which draws a translucent surface over whatever is behind it.",
        "The result depends on order, because each translucent layer blends over whatever was drawn before it. Renderers usually draw opaque objects first, then translucent ones sorted from back to front. Translucent surfaces usually test depth without writing it, so opaque objects in front still hide them but they don't hide each other. Sorting works per object, not per pixel, so a translucent mesh that overlaps itself still comes out wrong in places; order-independent transparency techniques fix that at the cost of extra memory and passes.",
      ],
      preset: { ...still, files: file(GLASS), stage: "blend", mark: "fn fs_main", pick: [0.42, 0.42], time: 5.8, scene: { camera, cull: "none", blend: "alpha", depthWrite: false } },
    },
    {
      id: "compute",
      title: "The compute pipeline",
      body: [
        "A [[stage:compute|compute pipeline]] has a single programmable stage and none of the graphics stages: no vertices, no rasterizer, no render target. A dispatch launches a grid of workgroups, each a fixed number of invocations [[code:@workgroup_size|declared in the shader]] (`@workgroup_size` in WGSL, `[numthreads]` in HLSL, `local_size_x` and its siblings in GLSL). Each invocation receives its [[code:global_invocation_id|position in the grid]] as ids (`global_invocation_id` in WGSL, `SV_DispatchThreadID` in HLSL, `gl_GlobalInvocationID` in GLSL), and the shader decides what an id stands for, such as one texel of an image or one particle of a simulation.",
        "A compute shader writes its results to storage buffers and storage textures. Invocations in one workgroup can share fast workgroup memory and wait for each other at a barrier, but a barrier only covers its own workgroup. Graphics and compute pipelines use the same buffers and textures, so a compute pass can produce data that a draw later in the same frame reads, such as a texture, particle positions or a list of the objects worth drawing.",
      ],
      preset: { ...still, files: file(COMPUTED), stage: "compute", mark: "@compute", scene: { camera, compute: { dispatch: [32, 32, 1], texture: [256, 256] } } },
    },
    {
      id: "simd",
      title: "SIMD execution and divergent branches",
      body: [
        "GPU cores don't run invocations one at a time. They run them in groups that share a single instruction stream, each invocation in its own lane of a wide SIMD unit: 32 lanes in an NVIDIA warp, 32 or 64 in an AMD wave. Vulkan and WGSL call the group a subgroup, HLSL a wave, Metal a SIMD-group. The group issues each instruction once for all its lanes. Fragments are shaded in quads, 2x2 blocks of neighbouring pixels, and every quad sits inside one group, so a group is made of whole 2x2 patches of the screen.",
        "A [[code:if (stripe|branch]] costs nothing extra when every lane in a group takes the same side. When lanes disagree, the group runs both sides one after the other, with the lanes that didn't take the current side switched off, so it pays for both. A branch on uniform data, or on a condition that changes over large areas of the screen, keeps most groups together. One that alternates every pixel or two splits nearly every group, and two expensive sides then cost about as much as running both everywhere.",
      ],
      preset: { ...still, files: file(DIVERGENT), pick: [0.297, 0.45], mark: "fn fs_main", inspect: { layout: "waves" } },
    },
    {
      id: "pipelines",
      title: "Building and binding a pipeline",
      body: [
        "Shader source is usually compiled ahead of time to an intermediate form: DXIL (or the older DXBC) for Direct3D 12, SPIR-V for Vulkan (from GLSL or HLSL), a Metal library for Metal. That form isn't yet what the GPU runs, and it's translated to the GPU's own instructions on the device. Direct3D 12 pipeline state objects, Vulkan pipelines and Metal render pipeline states bundle the shaders with the fixed-function state so the driver can prepare the whole combination once, when the object is created, instead of at draw time. Creation takes long enough that engines create pipelines while loading and keep caches of them; Vulkan's pipeline caches and Metal's binary archives store the results between runs.",
        "To draw, the command stream selects a pipeline, binds the groups of resources its layout expects (descriptor sets in Vulkan, descriptor tables under a root signature in Direct3D 12, argument buffers or individual slots in Metal, [[code:@group|the group numbers]] in WGSL), sets the vertex buffers and issues the draw call. Resources usually change between draws more often than pipelines do. I'd group them by how often they change, with per-frame data in one group and per-material and per-object data in others, so a draw rebinds only the groups that differ.",
      ],
      preset: { ...still, stage: "target", mark: "fn vs_main", inspect: { layout: "bind" } },
    },
  ],
};
