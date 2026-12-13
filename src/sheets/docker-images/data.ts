export interface DockerBlock {
  lines: readonly string[];
  note?: string;
}

export interface Row {
  term: string;
  text: string;
}

export const DOCKERFILE: readonly DockerBlock[] = [
  { lines: ["# syntax=docker/dockerfile:1"], note: "Pulls the latest stable 1.x Dockerfile syntax before the build." },
  { lines: ["FROM golang:1.26@sha256:<digest> AS build"], note: "A named stage. The digest holds the base image still when the tag moves." },
  { lines: ["WORKDIR /src"] },
  { lines: ["COPY go.mod go.sum ./"], note: "Only the dependency manifests, so the next step's download reruns only when they change." },
  {
    lines: ["RUN --mount=type=cache,target=/go/pkg/mod \\", "    --mount=type=secret,id=netrc,target=/root/.netrc \\", "    go mod download"],
    note: "The cache mount keeps modules between builds. The secret exists for this step only and is not stored in the layer or the cache.",
  },
  { lines: ["COPY . ."], note: "Any change in the context misses here and rebuilds every step after it." },
  {
    lines: ["RUN --mount=type=cache,target=/go/pkg/mod \\", "    --mount=type=cache,target=/root/.cache/go-build \\", "    CGO_ENABLED=0 go build -o /out/app ./cmd/app"],
    note: "The compiler cache survives the miss, so only changed packages recompile.",
  },
  { lines: [""] },
  { lines: ["FROM gcr.io/distroless/static-debian12 AS runtime"], note: "The final stage holds only what is copied into it." },
  { lines: ["COPY --from=build /out/app /app"], note: "Takes one file from the build stage; the toolchain stays behind." },
  { lines: ["USER nonroot"] },
  { lines: ['ENTRYPOINT ["/app"]'], note: "Exec form: the process is PID 1 and receives SIGTERM. The shell form runs it under /bin/sh -c, which doesn't pass signals on." },
];

export const KEYS: readonly Row[] = [
  { term: "FROM", text: "The base image. A tag can point to a newer image over time, and --pull checks for one; a digest always names the same image." },
  { term: "RUN", text: "The command text and the build arguments in scope. Files the command downloads or reads are not checked, so a cached RUN never expires on its own." },
  { term: "COPY, ADD", text: "A checksum over the copied files. Modification time is left out, so touching a file doesn't miss." },
  { term: "ARG", text: "A changed value misses at its first use, not where it is declared." },
  { term: "Secret mount", text: "The secret's id and target are in the key, its value is not. Changing only the value reuses the cache." },
  { term: "COPY --link", text: "Copied into its own layer, which stays valid when earlier steps change." },
];

export const RULES: readonly string[] = [
  "A miss rebuilds every later step in the same stage.",
  "Order steps from least to most often changed, so the source copy comes last.",
  "Copy the dependency manifests, install, then copy the rest.",
  "Run apt-get update and install in one RUN. An update on its own stays cached while the install list changes.",
  "--no-cache reruns every step, --no-cache-filter one stage, --pull fetches a newer base for the tag.",
  "BuildKit builds only the stages the target depends on.",
];

export const MOUNTS: readonly Row[] = [
  { term: "type=cache", text: "A directory that persists across builds and never enters the image. sharing=shared (default), private or locked for concurrent builds." },
  { term: "type=secret", text: "A file at /run/secrets/<id>, or target= a path, or env= a variable. Passed with --secret id=,src= or id=,env=. Build arguments and ENV persist in the image, so secrets go here." },
  { term: "type=ssh", text: "The SSH agent socket, for cloning private repositories. Passed with --ssh default." },
  { term: "type=bind", text: "Context files for one RUN, read-only. Their checksum is part of the step's key, but the files are not stored in the layer." },
];

export const IGNORE: readonly string[] = [
  "Read from the root of the context. A file named after the Dockerfile, such as build.Dockerfile.dockerignore next to it, takes precedence.",
  "Go filepath.Match patterns plus ** for any number of directories. A leading or trailing slash makes no difference.",
  "A line starting with ! re-includes; the last matching line decides.",
  "Excluding the Dockerfile still sends it to the builder, but COPY can't reach it.",
];

export const REFS: readonly Row[] = [
  { term: "Tag", text: "A mutable name. The publisher can point it at a new image, and a rebuild picks that up." },
  { term: "Digest", text: "sha256 of the manifest, so it names exactly one image. A multi-platform image has one digest for its index and one per platform." },
  { term: "name:tag@sha256:...", text: "The digest decides; the tag is for the reader. Pinning stops automatic base updates, so something has to bump the digest." },
];

export const PROMOTE: readonly string[] = [
  "Build and push once, and record the digest the push reports.",
  "Deploy by digest. Environments differ in configuration, not in the image.",
  "Promote by tagging the same digest in the registry. A rebuild from the same commit can pick up a newer base or newer packages and gives a different digest.",
];

export const COMMANDS: readonly Row[] = [
  { term: "docker build --target build .", text: "Stops at a stage." },
  { term: "docker build --check .", text: "Runs the Dockerfile checks without building." },
  { term: "--progress=plain", text: "Prints the full output of every step that runs." },
  { term: "--cache-to type=registry,ref=<repo>:cache,mode=max", text: "Exports the cache of every stage; --cache-from reads it in CI." },
  { term: "--metadata-file meta.json", text: "Writes the pushed digest to a file." },
  { term: "docker buildx imagetools inspect <ref>", text: "Digest and platforms of a remote image." },
  { term: "docker buildx imagetools create -t <repo>:prod <repo>@sha256:<digest>", text: "Adds a tag in the registry without pulling; a single index is copied as is." },
  { term: "docker image history <image>", text: "Each layer, its size and the instruction that made it." },
  { term: "docker builder prune", text: "Clears the build cache." },
];
