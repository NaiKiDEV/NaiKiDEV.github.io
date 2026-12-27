import type { Cutaway } from "../kit/types.ts";
import type { SceneSettings, ShaderPreset } from "../shaders/preset.ts";
import { CARDS_EARLY, FLOOR_INTERPOLATED, FLOOR_SAMPLED, LIT_RING, RING_FACETED, RING_OUTPUTS, RING_UNIFORM, SCREEN_POST, SPRITES_GLOW, TUBE_FACING } from "./shaders.ts";

const file = (label: string, code: string): ShaderPreset["files"] => [{ id: "main", label, code }];

const floorScene: SceneSettings = { mesh: "floor", cull: "none", camera: { distance: 2.6, tilt: 0.3 }, spin: 0 };

const slabScene: SceneSettings = { mesh: "slab", cull: "none", camera: { distance: 3.6, tilt: 0.55 }, spin: 0 };

const running: ShaderPreset = { files: file("ring.wgsl", LIT_RING), time: 4.9, play: false, pick: [0.5, 0.5], inspect: { layout: "fragments", grid: "fragments" } };

export const cutaway: Cutaway<ShaderPreset> = {
  slug: "fragment-shaders",
  title: "Fragment shaders",
  summary: "What a fragment shader receives and returns, how texture sampling and derivatives work across 2 x 2 quads, and how early depth testing, overdraw, blending and multisampling shape its cost.",
  topics: ["graphics", "games"],
  series: "shaders",
  order: 3,
  intro: [
    "A fragment shader is the program the GPU runs once for every fragment a draw produces. The rasterizer creates a fragment for each pixel a triangle covers, carrying the pixel's position, a depth and the vertex shader's outputs interpolated to that point. The fragment shader turns those into a value for each render target, the textures the draw writes into, and the value is usually a colour. Direct3D calls the stage the pixel shader, and Metal calls the program a fragment function.",
  ],
  visual: { label: "Drawing of the pixels around the picked one, its fragments and values, and shader code" },
  sections: [
    {
      id: "fragments",
      title: "One invocation per fragment",
      body: [
        "Rasterization tests each pixel's sample point, usually its centre, against a triangle and produces a fragment for every pixel inside it. The fragment shader runs once per fragment. Apart from derivatives, which compare a value with neighbouring invocations, each invocation sees only its own fragment's inputs and the data shared by the whole draw, so the GPU is free to run thousands of them at once in any order.",
        "A pixel gets [[px:fragments|one fragment from every triangle that covers it]], so where surfaces overlap the shader can run several times for the same pixel, and the depth test keeps the nearest result. The amount of fragment work follows the area the triangles cover on screen rather than their number: a mesh close to the camera costs more than the same mesh far away, and doubling the resolution in both directions makes four times as many fragments.",
      ],
      preset: running,
    },
    {
      id: "interpolation",
      title: "Interpolated inputs",
      body: [
        "A vertex output reaches the fragment shader as a blend of the triangle's three vertex values, weighted by where the pixel lies inside the triangle. The default, [[code:@location(0) uv,px:in0|perspective-correct interpolation]], divides each vertex's value by its clip-space w, blends those and the reciprocals of w across the screen, and divides the first result by the second. For a perspective projection w is the vertex's depth in front of the camera, so a texture coordinate changes slowly across the near part of a surface and quickly across the far part, the way the surface recedes.",
        "[[code:@interpolate(linear),px:in1|Linear interpolation]] (`@interpolate(linear)` in WGSL, `noperspective` in HLSL and GLSL) blends the values evenly across the triangle as it appears on screen. On a surface seen at an angle, a texture mapped that way bends where two triangles meet, because each triangle spreads the coordinates evenly in pixels instead of in depth. That evenness is what screen-space values need, such as a distance to an edge measured in pixels. [[code:@interpolate(flat),px:in2|Flat]] values aren't blended: every fragment gets one vertex's value, by default the triangle's first vertex in WGSL (`nointerpolation` in HLSL, `flat` in GLSL), and WGSL requires flat interpolation for integer values.",
      ],
      preset: { files: file("floor.wgsl", FLOOR_INTERPOLATED), scene: slabScene, time: 0, play: false, pick: [0.62, 0.52], mark: "struct VertexOut", inspect: { layout: "interpolation", grid: "colour", input: "uv_linear" } },
    },
    {
      id: "position-and-facing",
      title: "Position and facing",
      body: [
        "Two built-in inputs describe the fragment itself. The [[code:pixel: vec4f,px:position|position]] (`@builtin(position)` in WGSL, `SV_Position` in HLSL, `gl_FragCoord` in GLSL) holds the pixel's coordinates in the render target, with x and y at the pixel's centre, so they end in .5. Its z is the depth the depth test uses, and in WGSL and GLSL its w is the interpolated reciprocal of the clip-space w. A pattern computed from x and y stays fixed to the screen while the surface moves under it.",
        "The [[code:front: bool,px:triangle|facing]] input (`@builtin(front_facing)`, `SV_IsFrontFace`, `gl_FrontFacing`) says whether the triangle appears with the winding the pipeline treats as front. With culling off, the inside of an open mesh is drawn with the outside's normals, which point away from the viewer there, so its lighting is wrong unless the shader flips the normal or picks another material for back faces. Thin surfaces such as leaves or cloth can be drawn this way, as one layer of triangles seen from both sides.",
      ],
      preset: { files: file("tube.wgsl", TUBE_FACING), scene: { mesh: "tube", cull: "none", camera: { distance: 2.2 } }, time: 1.4, play: false, pick: [0.66, 0.5], mark: "struct FragmentIn", inspect: { layout: "facing", grid: "colour" } },
    },
    {
      id: "outputs",
      title: "Render targets, depth and discard",
      body: [
        "A fragment shader returns one value per [[code:@location(1) normal,px:out1|render target]], each marked with a location (`@location(n)` in WGSL, `SV_Target0` to `SV_Target7` in HLSL), so one pass can write several targets at once; Direct3D 12 binds up to eight. Deferred renderers use this to store each pixel's colour, normal and material values in separate targets, then compute the lighting from those textures in a later pass.",
        "The shader can also replace the fragment's depth with its own (`@builtin(frag_depth)`, `SV_Depth`, `gl_FragDepth`), for example to give a flat sprite the depth of the sphere it shows. It can [[code:discard,px:out0|discard]] the fragment too, so nothing is written for it, which is how alpha-tested foliage and fences cut their holes. A discarded invocation keeps running without producing output, because its neighbours may still need its values for their derivatives: WGSL turns it into a helper invocation, and HLSL's discard instruction keeps executing for the same reason.",
      ],
      preset: { files: file("ring.wgsl", RING_OUTPUTS), scene: { cull: "none" }, time: 5.8, play: false, pick: [0.574, 0.538], mark: "fn fs_main", inspect: { layout: "outputs", grid: "colour" } },
    },
    {
      id: "sampling",
      title: "Texture filtering and mipmaps",
      body: [
        "A texture coordinate rarely lands on a texel's centre (a texel is one pixel of a texture). Nearest filtering returns the closest texel, and linear filtering blends the four around the coordinate by distance, which smooths a texture seen close up. Neither helps when a pixel covers many texels: on a distant surface each pixel steps over a wide patch of texture but reads only a few texels, and which ones it hits changes from pixel to pixel and frame to frame, which shows as moire and shimmer.",
        "Mipmaps are a chain of [[px:mip|smaller copies]] of the texture, each half the width and height of the one before, down to 1 x 1, and they add a third to the texture's memory. The sampler measures how far the texture coordinate moves from one pixel to the next, in texels, and picks the level whose texels match that step: the level is the base-2 logarithm of the longer step, so a step of four texels selects level 2. Vulkan lets implementations approximate the step lengths within set bounds, so the level a GPU picks can differ a little from that formula.",
        "Trilinear filtering blends the two nearest levels. Anisotropic filtering picks the level from the shorter step instead, up to a set ratio, and combines several samples to cover the longer one, which keeps a surface seen at a grazing angle sharp. Plain [[code:textureSample(,px:mip|sampling]] (`Sample` in HLSL, `texture` in GLSL) does all of this; [[code:textureSampleLevel|textureSampleLevel]] (`SampleLevel`, `textureLod`) reads the level the shader passes, and `textureLoad` (`Load`, `texelFetch`) reads one texel without filtering.",
      ],
      preset: { files: file("floor.wgsl", FLOOR_SAMPLED), scene: floorScene, time: 0, play: false, pick: [0.3, 0.45], mark: "fn fs_main", inspect: { layout: "levels", grid: "colour", input: "uv" } },
    },
    {
      id: "derivatives",
      title: "Quads and derivatives",
      body: [
        "Fragments are shaded in [[px:quad|quads]], 2 x 2 blocks of neighbouring pixels whose four invocations run together. That gives the shader derivatives: [[code:dpdx,px:dpdx|dpdx]] and [[code:dpdy,px:dpdy|dpdy]] (`ddx` and `ddy` in HLSL, `dFdx` and `dFdy` in GLSL) return how much a value changes from one pixel to the next, horizontally or vertically, by subtracting what the invocation beside it in the quad computed. The fine variants take the difference along the invocation's own row or column of the quad, the coarse variants may share one difference across more of the quad, and plain dpdx is whichever the implementation chooses.",
        "Texture sampling uses derivatives to pick a mip level, and a shader can use them directly, such as building a [[code:cross(|face normal]] from the change in world position across a pixel, which shades each triangle flat. A triangle's edge rarely follows the quad grid, so the GPU fills the quad positions the triangle doesn't cover with [[px:helpers|helper invocations]]. They compute values for their neighbours' derivatives, but they write no memory and their outputs are dropped. A triangle covering one pixel still occupies a whole quad, so a mesh whose triangles are only a few pixels across spends a large share of its fragment work on helpers.",
      ],
      preset: { files: file("ring.wgsl", RING_FACETED), scene: { camera: { distance: 4.4 } }, time: 5.8, play: false, pick: [0.5, 0.5], mark: "fn fs_main", inspect: { layout: "quads", grid: "coverage", input: "world" } },
    },
    {
      id: "uniformity",
      title: "Derivatives in uniform control flow",
      body: [
        "A derivative subtracts values held by neighbouring invocations, so all four invocations of a quad have to reach the same derivative operation. Inside a branch that some of them skip, a neighbour has no value to give, and GLSL's specification calls the result undefined. Code that every invocation reaches on the same path is in uniform control flow. WGSL rejects a shader unless its uniformity analysis can prove that each derivative, and each sample that takes derivatives implicitly, is in uniform control flow, judged across all invocations of the draw rather than per quad.",
        "The fix moves the derivatives out of the branch. A shader can sample before the branch and use the result inside it, or compute [[code:let dx,px:dpdx|the derivatives]] where control flow is uniform and pass them to an [[code:textureSampleGrad|explicit-gradient sample]] (`textureSampleGrad` in WGSL, `SampleGrad` in HLSL, `textureGrad` in GLSL), which is allowed anywhere because it computes no derivatives itself. Sampling with an explicit level is allowed anywhere for the same reason.",
      ],
      preset: { files: file("ring.wgsl", RING_UNIFORM), scene: { camera: { distance: 4.4 } }, time: 0, play: false, pick: [0.6, 0.37], mark: "fn fs_main", inspect: { layout: "branch", grid: "coverage", input: "uv" } },
    },
    {
      id: "early-depth",
      title: "Early depth testing",
      body: [
        "The depth test is defined to run after the fragment shader, and a fragment that then fails it was shaded for nothing. When the test's result can't depend on the shader, the GPU may run it first and skip the shader for [[px:fragments|fragments that are already hidden]]. Drawing opaque objects from front to back helps, because the nearest surfaces fill the depth buffer early and the fragments behind them fail before they run.",
        "Anything that makes the test depend on the shader, or gives the shader effects beyond its outputs, keeps the test after it. Writing [[code:frag_depth|depth]] does, because the test needs the written value, and so does writing to storage buffers or textures, because those writes must happen even for a fragment that fails. A shader can also declare how it behaves: HLSL's `[earlydepthstencil]`, GLSL's `early_fragment_tests` and Metal's `[[early_fragment_tests]]` force the tests before the shader, and conservative depth outputs (`SV_DepthGreaterEqual` in HLSL, `depth_greater` in GLSL) promise that the written depth only moves one way, so the test can still run early.",
      ],
      preset: { files: file("cards.wgsl", CARDS_EARLY), scene: { mesh: "cards", cull: "none" }, time: 0, play: false, pick: [0.52, 0.5], mark: "struct FragmentOut", inspect: { layout: "early", grid: "fragments", input: "uv" } },
    },
    {
      id: "full-screen",
      title: "Overdraw and full-screen passes",
      body: [
        "Overdraw is shading the same pixel more than once in a frame. Opaque geometry drawn front to back keeps it low through early depth testing, but translucent surfaces can't avoid it, because every layer has to be shaded and blended. A cloud of smoke particles can shade the pixels under it many times over, and its cost grows with the number of layers as well as the area it covers.",
        "Post-processing passes, such as blur or tone mapping, run a fragment shader once over every pixel by drawing geometry that covers the screen and reading earlier results from textures. Two triangles forming a rectangle work, but [[px:quad,px:helpers|the quads along their shared diagonal]] are shaded by both triangles, each filling its missing pixels with helpers. I'd draw a single triangle larger than the screen instead: rasterization only produces fragments inside the screen, and every quad then belongs to one triangle.",
      ],
      preset: { files: file("screen.wgsl", SCREEN_POST), scene: { mesh: "screen", cull: "none" }, pick: [0.5, 0.5], mark: "fn fs_main", inspect: { layout: "screen", grid: "fragments" } },
    },
    {
      id: "blending",
      title: "Blending after the shader",
      body: [
        "In the common pipeline a fragment shader returns a colour and an alpha without reading what its pixel already holds. Direct3D 12, for example, treats a texture in the render-target state as write-only, and shaders can read it only after it moves to a shader-resource state. [[px:stored|Blending]], the fixed stage after the shader, combines the new colour with the stored one using factors and an operation set on the pipeline. Additive blending sums them, which suits light and fire: a sum doesn't depend on the order of its terms, so [[px:outputs|additive layers]] need no sorting.",
        "Alpha blending weights the new colour by its alpha and the stored one by one minus that alpha. With premultiplied alpha the shader has already multiplied its colour by alpha, and the blend uses a factor of one for the new colour instead, so one blend state draws both translucent surfaces and additive light, which outputs an alpha of zero. Where a shader must combine with the stored value in a way blending can't express, Metal's `[[color(m)]]` input on Apple GPUs reads the value at the fragment's own pixel, and Vulkan's input attachments read what an earlier subpass stored there.",
      ],
      preset: { files: file("sprites.wgsl", SPRITES_GLOW), scene: { mesh: "sprites", cull: "none", blend: "add", depthWrite: false }, time: 0, play: false, pick: [0.46, 0.475], mark: "fn fs_main", inspect: { layout: "blending", grid: "fragments" } },
    },
    {
      id: "multisampling",
      title: "Multisampling and per-sample shading",
      body: [
        "Multisample anti-aliasing (MSAA) gives each pixel several [[px:samples|sample points]] and stores a colour and a depth for each. The rasterizer records which samples a triangle covers and the depth test runs per sample, but the fragment shader runs once per pixel and its result is written to every covered sample. A pixel on a triangle's edge ends up with some samples from the triangle and some from what lies behind it, and resolving the samples into one colour per pixel blends the edge. Shading cost stays per pixel, while memory and the per-sample tests grow with the sample count.",
        "Shading once per pixel evaluates the inputs at the pixel's centre, which at an edge can lie outside the triangle, so the values are extrapolated beyond it; centroid interpolation moves that point into the covered part of the pixel. When the shader's result uses the sample index (`@builtin(sample_index)` in WGSL, `SV_SampleIndex` in HLSL, `gl_SampleID` in GLSL), or in WGSL and HLSL interpolates an input per sample, it runs once per covered sample instead. That also smooths detail inside triangles, such as a fine pattern, and multiplies the fragment work by the sample count.",
      ],
      preset: { files: file("ring.wgsl", LIT_RING), time: 5.8, play: false, pick: [0.5, 0.277], inspect: { layout: "samples", grid: "samples" } },
    },
  ],
};
