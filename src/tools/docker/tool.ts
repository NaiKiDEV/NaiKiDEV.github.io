import type { Tool } from "../kit/types.ts";
import { BASE, DOCKERIGNORE, MANIFESTS_FIRST, MULTI_STAGE, PINNED, PLATFORM_BASE, SHARED_BASE, SOURCE_FIRST, WITH_CACHE_MOUNT, type DockerPreset } from "./project.ts";

const files = (dockerfile: string, ignore = DOCKERIGNORE): DockerPreset["files"] => ({ Dockerfile: dockerfile, ".dockerignore": ignore });

export const tool: Tool<DockerPreset> = {
  slug: "docker",
  title: "Docker images",
  summary: "How Docker builds an image from a Dockerfile, which steps the build cache reuses, and how one image moves from a build to production.",
  topics: ["delivery"],
  order: 1,
  intro: [
    "A Docker image is a filesystem, stored as a stack of layers, plus a configuration that says how to run it: the command, the environment variables and the user. A Dockerfile lists the steps that produce the image, and the build runs them against the build context, the set of files sent to the builder.",
    "BuildKit, the builder Docker uses by default, keeps a cache of the steps it has run and looks each step up by a key made from its inputs. A rebuild runs only the steps whose key is new, so the order of the steps and the files each one reads decide how long a build takes after a change.",
    "The example is a small Node.js web service with a lockfile, TypeScript source and tests.",
  ],
  instrument: {
    label: "Dockerfile and build",
    files: [
      { id: "Dockerfile", label: "Dockerfile" },
      { id: ".dockerignore", label: ".dockerignore" },
    ],
    panels: [{ id: "context", label: "Files" }],
  },
  sections: [
    {
      id: "image",
      title: "Layers, config and manifest",
      body: [
        "Each step that changes files, such as a [[step:COPY|copy]] or a [[step:RUN|command]], produces a layer: an archive of the files it added, changed or deleted. Steps that set metadata, such as [[step:ENV|environment variables]], the [[step:USER|user]] or the [[step:CMD|start command]], change only the config and add no layer.",
        "The manifest lists the config and the layers in order, and each of them is stored and fetched by the SHA-256 digest of its bytes. The digest of the manifest therefore identifies the image exactly: a different byte in any layer or in the config gives a different digest. A registry stores each layer once however many images use it, and a machine that already holds a base image's layers downloads only the layers built on top.",
      ],
      preset: { files: files(SOURCE_FIRST), before: null },
    },
    {
      id: "cache-key",
      title: "How the build cache decides",
      body: [
        "A step's cache key combines the key of the step before it with the step's own definition. For a copy, the definition includes a checksum of every file copied, made from its content and attributes such as permissions; modification times don't count. For a command, it includes the command text, the environment variables and build arguments in effect, the user and the working directory, and nothing the command downloads or reads while it runs.",
        "A step whose key the builder already holds is a cache hit: the stored layer is reused and the step doesn't run. A step with a new key is a miss and runs, and its result gives every later step in the stage a new parent, so they miss too even if their own lines haven't changed. A source edit under a [[step:COPY . .|copy of the whole build context]] that comes before the [[step:npm ci|dependency install]] therefore reruns the install.",
        "Because nothing the command downloads is part of the key, a cached install keeps the package versions it got the first time. Newer versions arrive when an earlier step changes, when the cache is cleared, or when the build runs without the cache.",
      ],
      preset: { files: files(SOURCE_FIRST), changed: ["src/server.ts"] },
    },
    {
      id: "ordering",
      title: "Dependency manifests before source",
      body: [
        "Source files change in almost every commit, while the dependency manifest (the file that lists the packages) and its lockfile change when a package is added or upgraded. [[step:COPY package.json|Copying those two files]] first, installing, and [[step:COPY . .|copying the rest]] afterwards gives the install a key that depends only on them. A source edit then misses from the second copy onwards and the install stays cached.",
        "The same order works for any package manager with a lockfile: the project files before a .NET restore, go.mod and go.sum before downloading Go modules, the requirements file before pip. The cost is a Dockerfile that names those files, and it has to change when the project gains another one, such as a new workspace package in a monorepo.",
      ],
      preset: { files: files(MANIFESTS_FIRST), changed: ["src/server.ts"] },
    },
    {
      id: "cache-mounts",
      title: "Cache mounts",
      body: [
        "When the lockfile does change, the install reruns, and a rerun starts from the previous step's files, without the download cache the package manager filled last time. A [[step:--mount=type=cache|cache mount]] gives the command a directory that stays on the builder between builds and never becomes part of the image, so a rerun downloads only new or changed packages.",
        "The mount holds the package manager's cache, so the install still runs and still produces a new layer. Its contents are not part of any cache key, and they belong to one builder: they are not exported with the build cache and start empty on a machine that hasn't run the build before.",
      ],
      preset: { files: files(WITH_CACHE_MOUNT), changed: ["package-lock.json"] },
    },
    {
      id: "context",
      title: "The build context and .dockerignore",
      body: [
        "The build context is the set of files the client sends to the builder, usually the project directory. A [[step:COPY . .|copy of the whole context]] checksums all of it, including the [[file:.git/index|.git directory]], which changes with every commit, local dependency and build output folders, and files that hold secrets. Each of them can miss the cache on its own, and whatever is copied ends up in a layer of the image.",
        "A .dockerignore file at the root of the context removes paths before the context is sent. Patterns match from the context root, ** matches any number of directories, a line starting with ! includes a path again, and the last line that matches a path decides. Secrets needed during the build, such as a token for a private package registry, go in a secret mount, which makes the secret available to one command without storing it in a layer or in a cache key.",
      ],
      snippet: { lang: "text", code: DOCKERIGNORE },
      preset: { files: files(MANIFESTS_FIRST, ""), changed: [".git/index"] },
    },
    {
      id: "multi-stage",
      title: "Multi-stage builds",
      body: [
        "A Dockerfile can define several stages, each starting with its own FROM line. A stage can [[stage:build|start from another stage]] or copy files out of one, and those references form a graph. BuildKit builds only the stages the target stage depends on, runs stages that don't depend on each other in parallel, and treats identical steps in two stages, such as the same base image, as one step that runs once.",
        "A common split keeps compilers, dev dependencies and tests in earlier stages and copies only the build output and production dependencies into a [[stage:runtime|runtime stage]]. The runtime image then holds fewer packages to patch and less to pull, and a [[stage:test|test stage]] can run in CI as its own target without being part of the image. A copy from another stage is keyed by a checksum of the files it takes, so it misses only when that stage produces different files.",
      ],
      preset: { files: files(MULTI_STAGE), before: null },
    },
    {
      id: "ci",
      title: "The cache on CI runners",
      body: [
        "The cache lives in the builder, and a CI job that starts on a fresh machine starts with an empty one. Exporting the cache after each build, to a registry or to the CI system's cache storage, and importing it at the start of the next one gives a fresh runner the hits a long-lived builder would get.",
        "The export has two modes. The default, min, stores only the layers of the final image, so steps in earlier stages miss on the next runner; max stores every step of every stage, at the cost of a larger upload and more storage. Cache mounts are never exported, so on a fresh runner an install that reruns downloads everything again.",
      ],
      snippet: {
        lang: "sh",
        code: `docker buildx build \\
  --cache-from type=registry,ref=registry.example.com/team/api:buildcache \\
  --cache-to type=registry,ref=registry.example.com/team/api:buildcache,mode=max \\
  --push -t registry.example.com/team/api:3f9a1c0 .`,
      },
      preset: { files: files(MULTI_STAGE), runner: "min", changed: ["src/server.ts"] },
    },
    {
      id: "base-images",
      title: "Base images, tags and digests",
      body: [
        "A [[step:FROM|FROM line]] names a base image by tag, and a tag is a pointer that the publisher moves each time it rebuilds the image with fixes. Each pull resolves the tag to the digest it points to at that moment. A new digest gives the first step a new key, so every step after it in the stage runs again.",
        "Adding the digest to the tag pins the base image: the same Dockerfile and context give the same base until someone edits the line, and a publisher's push no longer changes the build. The cost is that fixes in the base image stop arriving by themselves, so pinned digests need a dependency bot such as Renovate or Dependabot to propose each update as a reviewed change.",
      ],
      snippet: { lang: "dockerfile", code: `FROM ${PINNED}` },
      preset: { files: files(MANIFESTS_FIRST), moved: [BASE] },
    },
    {
      id: "promotion",
      title: "Building once and promoting a digest",
      body: [
        "Building the image separately for each environment produces different images: the base tag may have moved, a package mirror may serve newer versions, and timestamps differ. Building once, pushing, and deploying the same digest to each environment in turn means production runs the bytes that passed testing.",
        "Tags name images for people and tooling: one per commit, plus moving tags such as an environment name or latest. Amazon ECR, Google Artifact Registry and Docker Hub can make tags immutable, so a commit tag can't be overwritten once pushed. A deployment that refers to the image by digest, or resolves the tag to a digest when it's created, keeps running the same image when a tag moves. Promotion to the next environment then adds a tag or changes the digest in that environment's configuration, without a rebuild.",
      ],
      snippet: {
        lang: "sh",
        code: `docker buildx imagetools create \\
  --tag registry.example.com/team/api:production \\
  registry.example.com/team/api@sha256:<digest>`,
      },
    },
    {
      id: "platforms",
      title: "Multi-platform images",
      body: [
        "An image for one platform has one manifest. A multi-platform image adds an image index that lists a manifest per platform, such as linux/amd64 and linux/arm64, and a client pulling the tag receives the manifest for its own platform. Each platform is built separately with its own cache keys, so the work grows with the number of platforms.",
        "Building for a platform other than the builder's own runs the steps under QEMU emulation, which is much slower for compilation. The alternatives are a native builder node for each architecture, or a build stage that runs on the builder's own platform and cross-compiles for the target, which suits languages with good cross-compilation such as Go, Rust and .NET.",
      ],
      snippet: {
        lang: "dockerfile",
        code: `FROM --platform=$BUILDPLATFORM golang:1.26 AS build
ARG TARGETOS TARGETARCH
WORKDIR /src
COPY . .
RUN GOOS=$TARGETOS GOARCH=$TARGETARCH go build -o /out/api .

FROM gcr.io/distroless/static-debian12
COPY --from=build /out/api /api
ENTRYPOINT ["/api"]`,
      },
    },
    {
      id: "supply-chain",
      title: "Provenance, SBOMs and signatures",
      body: [
        "BuildKit can attach attestations to an image: a provenance record of how it was built (the source, the Dockerfile, the build arguments and the builder) and an SBOM, a software bill of materials that lists the packages inside. They are stored as extra manifests in the image index, in the in-toto format, so a client can read them without pulling the image. Buildx adds minimal provenance by default; an SBOM and full provenance have to be requested.",
        "A signature ties a digest to whoever signed it. Cosign from the Sigstore project and Notation from the Notary Project sign the digest and store the signature in the registry next to the image; Docker Content Trust, the older mechanism, has been retired. Platforms enforce signatures at deployment, with an admission policy in the cluster that rejects images without a valid signature from the organisation's pipeline or without provenance from an approved builder, and security teams use SBOMs to find every image that contains a vulnerable package.",
      ],
      snippet: {
        lang: "sh",
        code: `docker buildx build --sbom=true --provenance=mode=max \\
  --push -t registry.example.com/team/api:3f9a1c0 .
cosign sign registry.example.com/team/api@sha256:<digest>`,
      },
    },
    {
      id: "shared-bases",
      title: "Shared base images",
      body: [
        "A platform team often publishes base images for the whole organisation: a language runtime with certificates, a non-root user and approved packages. Services build [[step:FROM registry.example.com|from them]], so a fix in the base reaches every service on its next build, and one scan of the base covers the layers all services share.",
        "The cost is the fan-out. Each update gives the base a new digest, so every service's build misses the cache from its first step, and every service rebuilds, retests and redeploys. Publishing on a schedule and letting a bot open the digest update in each repository keeps that predictable. Copies made with the [[step:--link|link option]] become independent layers that BuildKit can place on a new base as they are, so a runtime stage that only copies output from other stages moves to the new base without repeating its copies.",
      ],
      preset: { files: files(SHARED_BASE), moved: [PLATFORM_BASE] },
    },
  ],
  related: [{ label: "Docker cheat sheet", href: "/sheets/docker-images/" }],
};
