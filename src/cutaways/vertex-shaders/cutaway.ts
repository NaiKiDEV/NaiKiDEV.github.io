import type { Cutaway } from "../kit/types.ts";
import type { SceneSettings, ShaderFile, ShaderPreset } from "../shaders/preset.ts";
import { CUBES, PER_FRAGMENT, PER_VERTEX, RING, SKINNED, SPRITES, STRETCHED, WAVES } from "./shaders.ts";
import type { RecordSpec } from "./views/records.ts";

const files = (s: { vertex: string; fragment: string; pose?: string }): ShaderFile[] => [
  { id: "vertex", label: "vertex.wgsl", code: s.vertex },
  { id: "fragment", label: "fragment.wgsl", code: s.fragment, locked: true },
  ...(s.pose ? [{ id: "pose", label: "pose.wgsl", code: s.pose, locked: true }] : []),
];

const INSTANCE_DATA: RecordSpec = {
  title: "Instance data",
  binding: 3,
  by: "instance",
  stride: 32,
  fields: [
    { name: "offset", offset: 0, size: 3, kind: "f32" },
    { name: "scale", offset: 12, size: 1, kind: "f32" },
    { name: "tint", offset: 16, size: 4, kind: "f32" },
  ],
};

const SKIN_DATA: RecordSpec = {
  title: "Skin data",
  binding: 4,
  by: "vertex",
  stride: 32,
  fields: [
    { name: "joints", offset: 0, size: 4, kind: "u32" },
    { name: "weights", offset: 16, size: 4, kind: "f32" },
  ],
};

const ring = files(RING);
const CLEAR = [0.0706, 0.0784, 0.0863] as const;
const scene: SceneSettings = { camera: { distance: 4.3, fov: 0.6, near: 3, far: 5.6 }, clear: CLEAR };
const still: ShaderPreset = { files: ring, scene, pick: [0.44, 0.3], time: 1.2 };

export const cutaway: Cutaway<ShaderPreset> = {
  slug: "vertex-shaders",
  title: "Vertex shaders",
  summary: "What a vertex shader reads and returns, the fixed stages that turn its output into pixel positions, and how games use it for instancing, skinning, moving geometry and billboards.",
  topics: ["graphics", "games"],
  series: "shaders",
  order: 2,
  intro: [
    "A vertex shader is the programmable stage that runs once for each vertex a draw reads. It receives that vertex's attributes and the data shared by the whole draw, and returns the vertex's position in clip space along with any values the later stages need. Its basic job is placing a mesh in the world and projecting it for the camera, and games also use it to draw many copies of a mesh at once, bend characters along their skeletons, move water and foliage, and turn quads towards the camera.",
    "The examples draw a ring, a field of cubes, a patch of water, a bending tube and a cloud of sprites, each with its own vertex shader.",
  ],
  visual: { label: "Drawings of the mesh, the picked vertex in every space, and shader code" },
  sections: [
    {
      id: "invocations",
      title: "One invocation per vertex",
      body: [
        "The GPU runs the vertex shader once for every vertex of a draw, and for every vertex of every copy when the draw is instanced. An invocation sees only its own vertex. It can't read the other vertices of its triangle, and it can't add or remove vertices, because triangles are assembled only after the vertex shader has run. That independence lets the GPU shade vertices in any order and many at once.",
        "Its [[vx:inputs|inputs]] are the vertex's attributes, read from vertex buffers in the format the vertex layout declares for each location (`@location` in WGSL, `layout(location = n)` in GLSL, a semantic such as TEXCOORD0 in HLSL), two counters, and uniform data that is the same for the whole draw. The vertex index numbers the vertices of the draw, and in a draw with an index buffer it comes from the vertex's entry in that buffer. The instance index says which copy of an instanced draw is running. WGSL calls them `vertex_index` and `instance_index`, HLSL `SV_VertexID` and `SV_InstanceID`, and GLSL for Vulkan `gl_VertexIndex` and `gl_InstanceIndex`.",
      ],
      preset: { ...still, mark: "struct VertexIn", inspect: { layout: "invocations" } },
    },
    {
      id: "outputs",
      title: "Clip-space position and other outputs",
      body: [
        "A vertex shader must return a position in clip space: four components x, y, z and w, which the fixed stages after it divide by w to place the vertex in the render target (`@builtin(position)` in WGSL, `SV_Position` in HLSL, `gl_Position` in GLSL). Every [[vx:outputs|other output]] is a value for the rasterizer to interpolate, such as a normal, texture coordinates or a world position. Each fragment receives a weighted blend of its triangle's three vertex values, perspective-correct by default, so every output adds interpolation work for each fragment that reads it.",
        "Two pipelines that draw the same mesh sometimes need identical positions, such as a depth-only pass followed by a shading pass that keeps only fragments whose depth equals the stored one. Compilers optimize each shader on its own and can round the same arithmetic differently, so the position is marked invariant: `@invariant` in WGSL, `invariant gl_Position` in GLSL, the `precise` keyword in HLSL.",
      ],
      preset: { ...still, mark: "struct VertexOut", inspect: { layout: "outputs" } },
    },
    {
      id: "transforms",
      title: "From object space to clip space",
      body: [
        "A mesh's positions are stored in object space, relative to the mesh's own origin. Three matrices take them to clip space. The [[code:frame.model|model matrix]] places the object in world space, the view matrix moves the world so the camera sits at the origin looking along one axis, and the projection matrix maps what the camera can see into clip space. With the vector on the right of each multiplication, the matrix nearest the vector applies first, so the whole chain reads projection times view times model times position.",
        "The view and projection matrices are the same for every vertex drawn from one camera, so the CPU usually multiplies them once into a [[code:view_proj|view-projection matrix]], leaving two matrix multiplications per vertex. The [[vx:out:world|world position]] is often returned as an output as well, because a point light's brightness depends on each fragment's distance to the light in world space.",
      ],
      preset: { ...still, mark: "fn vs_main", inspect: { layout: "spaces" } },
    },
    {
      id: "divide",
      title: "Perspective divide and viewport transform",
      body: [
        "Fixed stages turn the clip-space position into a pixel position. Clipping cuts triangles against the visible volume while they are still in clip space, where x and y lie between -w and w. The perspective divide then divides x, y and z by w, giving [[vx:ndc|normalized device coordinates]] (NDC), in which the visible area spans -1 to 1 in x and y. A perspective projection makes w grow with distance from the camera, so the divide is what shrinks distant geometry. The viewport transform scales NDC to [[vx:framebuffer|framebuffer coordinates]], in pixels from a corner of the render target, and maps z into the range the depth test compares.",
        "The shader returns the position before the divide because clipping needs w. A vertex behind the camera has a negative w, and dividing by it would mirror the vertex to the other side of the screen. The rasterizer also keeps each vertex's w to make interpolation perspective-correct.",
        "The APIs differ on two conventions around the divide. Clip-space z runs from 0 to w in Direct3D, Metal and Vulkan, and from -w to w in OpenGL by default, so a projection matrix built for one convention places depth wrongly under the other. NDC y points up in Direct3D, Metal and OpenGL, while Vulkan maps y = -1 to the top of the viewport, so renderers that also target Vulkan flip y in the projection matrix or set a negative viewport height, which Vulkan allows from version 1.1. Flipping y mirrors the image, which reverses the winding of every triangle on screen, so the front-face setting has to flip with it.",
      ],
      preset: { ...still, mark: "out.clip =", inspect: { layout: "divide" } },
    },
    {
      id: "normals",
      title: "Transforming normals",
      body: [
        "A normal is a unit direction perpendicular to the surface, used for lighting. Transformed by the model matrix with w set to 0, so translation doesn't apply, it stays perpendicular under rotation and uniform scale. A non-uniform scale breaks that. Stretching an object tall makes its sides steeper, but a normal stretched by the same scale tilts towards vertical instead of away from it, and the surface is lit as if it faced another way.",
        "The matrix that keeps normals perpendicular is the inverse transpose of the model matrix's upper 3x3. For a rotation it is the rotation itself, and for a scale it divides where positions multiply, as the [[code:in.normal / scale|normal in this shader]] does; normalizing afterwards restores unit length. WGSL, HLSL and the Metal Shading Language have no matrix inverse function, so the normal matrix is usually computed on the CPU next to the model matrix, or skipped for objects that are only rotated and scaled uniformly.",
      ],
      preset: { ...still, files: files(STRETCHED), pick: [0.35, 0.355], time: 2.5, mark: "out.normal", inspect: { layout: "normals" } },
    },
    {
      id: "indices",
      title: "Index buffers and reused vertices",
      body: [
        "Most vertices of a closed mesh belong to several triangles; on a grid of quads split into triangles, an inner vertex belongs to six. A plain triangle list repeats such a vertex [[vx:copies|for every triangle that uses it]], and each copy is fetched and shaded again with the same result. An index buffer stores each distinct vertex once and lists every triangle as three indices into the vertex buffer, usually 16 or 32 bits each, which shrinks the vertex data and lets the GPU recognise a vertex it has seen before.",
        "When an index repeats, the GPU may reuse the outputs it already computed for that vertex instead of running the shader again. The Vulkan specification allows this whenever the results would be identical and leaves when it happens to the implementation. Hardware keeps only recent results, so the order of the triangles decides how often reuse happens, and mesh optimizers reorder triangles to raise the hit rate of this post-transform vertex cache.",
      ],
      preset: { ...still, inspect: { layout: "indices" } },
    },
    {
      id: "instancing",
      title: "Instancing",
      body: [
        "Instancing draws one mesh many times in a single draw call, and the [[vx:in:instance|instance index]] tells each invocation which copy it belongs to. Per-copy data, such as an offset, a scale or a colour, comes from a [[vx:records|storage buffer indexed by the instance index]], or from a vertex buffer that the vertex layout marks to advance once per instance instead of once per vertex. Repeated objects such as grass, debris or crowds are drawn this way, because one instanced draw replaces a draw call per copy and the CPU time it takes to issue each one.",
        "Instancing saves CPU work, not vertex work. The vertex shader still runs for every vertex of every copy, including copies outside the view, so renderers cull instances before drawing them. The instance index isn't numbered the same way everywhere: WGSL and GLSL for Vulkan start it at the draw's first instance, while HLSL's `SV_InstanceID` starts at zero in every draw, so the same indexing code reads different elements unless the offset is passed in separately.",
      ],
      preset: {
        files: files(CUBES),
        pick: [0.5, 0.47],
        time: 3.4,
        mark: "let item",
        scene: { mesh: "cube", instances: 25, camera: { distance: 2.5, tilt: 0.7, fov: 0.84, near: 1.2, far: 3.8 }, clear: CLEAR },
        inspect: { layout: "instances", records: INSTANCE_DATA },
      },
    },
    {
      id: "displacement",
      title: "Moving vertices: waves and wind",
      body: [
        "A vertex shader can move vertices every frame from a formula, leaving the vertex buffer unchanged. Water is often a flat grid whose height at each vertex is a sum of waves computed from the vertex's position and the time. Foliage sways by an offset that grows with the vertex's height above the ground, so the base stays in place. Moving the surface changes its slope, so the shader also computes a new normal from the [[code:let slope|derivative of the same formula]]; keeping the original normal would light the waves as if the water were still flat.",
        "Displacement only moves the vertices that exist, so the surface can't show detail finer than the spacing between them, and a wave shorter than two grid cells turns into a different, longer pattern. The CPU also no longer knows where the geometry ends up. Bounding volumes used for culling must be enlarged by the largest displacement, or an object at the edge of the view gets culled while part of it should still be visible.",
      ],
      preset: { files: files(WAVES), pick: [0.5, 0.55], time: 0, play: true, mark: "let height", scene: { mesh: "grid", camera: { distance: 3, tilt: 0.5, fov: 0.7, near: 1.4, far: 4.6 }, clear: CLEAR }, inspect: { layout: "waves" } },
    },
    {
      id: "skinning",
      title: "Skinning with joint weights",
      body: [
        "Skinning bends a mesh with a skeleton. Each frame the animation system computes one matrix per joint, which takes a vertex from where it was modelled to where that joint has moved it. Each vertex carries a few [[vx:records|joint indices and weights]], as attributes or as data the shader reads from a storage buffer by vertex index; glTF, for example, stores them in sets of four. The vertex shader blends its joints' matrices by weight and transforms the position and normal with the blend, so a vertex near an elbow follows both bones in proportion.",
        "Blending matrices linearly is cheap but doesn't preserve volume. Where two joints rotate far apart around the bone's length, as in a twisting wrist, the blend pulls vertices towards the bone, and at half a turn they collapse onto it; rigs spread a twist over extra joints, and dual quaternion skinning blends rotations instead of matrices to avoid the collapse. A mesh drawn in several passes repeats its skinning in each one, so Unreal Engine's skin cache, for example, skins each vertex once in a compute shader and reuses the result in its depth, base and velocity passes.",
      ],
      preset: {
        files: files(SKINNED),
        pick: [0.545, 0.55],
        time: 0,
        mark: "for (var i",
        scene: { mesh: "tube", compute: { dispatch: [1, 1, 1] }, camera: { distance: 3.4, fov: 0.7, near: 2, far: 5 }, clear: CLEAR },
        inspect: { layout: "skinning", records: SKIN_DATA },
      },
    },
    {
      id: "billboards",
      title: "Billboards",
      body: [
        "A billboard is a quad that always faces the camera, used for particles, distant trees, markers and labels. Every corner of the quad stores the same centre position plus which corner it is, and the vertex shader pushes each corner out from the centre in directions tied to the camera, so the quad stays flat to the screen however the object or the camera turns.",
        "A billboard sized in world units offsets its corners along the camera's right and up vectors before the projection, so it shrinks with distance like the rest of the scene. One sized in pixels, such as a marker, offsets them after the projection: the pixel offset is converted to NDC units and [[code:clip.w|multiplied by w]], so the perspective divide cancels the multiplication and the quad keeps its size on screen at any distance.",
      ],
      preset: { ...still, files: files(SPRITES), pick: [0.5, 0.3], mark: "clip +=", scene: { ...scene, mesh: "sprites" }, inspect: { layout: "billboards" } },
    },
    {
      id: "cost",
      title: "Per-vertex or per-fragment work",
      body: [
        "Work in the vertex shader runs once per vertex, and the rasterizer interpolates its result across each triangle, which costs far less than repeating the work per fragment while triangles cover many pixels each. Interpolation only reproduces values that change close to linearly across a triangle. Lighting computed per vertex, known as Gouraud shading, misses changes that happen inside one triangle: a nearby light's bright spot takes the shape of the triangles under it, and a highlight that falls between vertices disappears.",
        "The balance changes as triangles shrink. A dense mesh far from the camera can run more vertex invocations than it produces fragments, and fragments are shaded in 2x2 quads, so a triangle covering one pixel still occupies a whole quad of invocations. Level of detail swaps in meshes with fewer vertices as objects get smaller on screen. I'd keep per-vertex work to values that vary slowly across a surface, such as fog by distance, and compute lighting per fragment.",
      ],
      preset: { ...still, files: files(PER_VERTEX), pick: [0.74, 0.5], mark: "out.light", scene: { ...scene, spin: 0 }, inspect: { layout: "cost", compare: files(PER_FRAGMENT) } },
    },
  ],
};
