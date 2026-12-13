import type { Preset } from "../kit/types";
import { digestOf, type ContextFile } from "./model";

export interface DockerPreset extends Preset {
  readonly files: { readonly Dockerfile: string; readonly ".dockerignore": string };
  readonly before?: { readonly Dockerfile?: string; readonly ".dockerignore"?: string } | null;
  readonly changed?: readonly string[];
  readonly moved?: readonly string[];
  readonly runner?: "min" | "max";
  readonly target?: string;
}

export const FILES: readonly ContextFile[] = [
  { path: "Dockerfile", size: 900 },
  { path: ".dockerignore", size: 80 },
  { path: "package.json", size: 1_400 },
  { path: "package-lock.json", size: 214_000 },
  { path: "tsconfig.json", size: 600 },
  { path: "src/server.ts", size: 3_100 },
  { path: "src/routes/orders.ts", size: 5_400 },
  { path: "src/db.ts", size: 2_200 },
  { path: "test/orders.test.ts", size: 6_300 },
  { path: "README.md", size: 4_200 },
  { path: ".env", size: 310 },
  { path: ".git/HEAD", size: 41 },
  { path: ".git/index", size: 48_000 },
  { path: ".git/objects/pack/pack-1.pack", size: 38_000_000 },
  { path: "node_modules/.package-lock.json", size: 190_000 },
  { path: "node_modules/typescript/lib/typescript.js", size: 9_100_000 },
  { path: "node_modules/@esbuild/linux-x64/bin/esbuild", size: 10_400_000 },
  { path: "dist/server.js", size: 9_200 },
];

export const EDITABLE = new Set(FILES.map((f) => f.path).filter((p) => p !== "Dockerfile" && p !== ".dockerignore"));

export const BASE = "node:24-slim";
export const PLATFORM_BASE = "registry.example.com/platform/node:24";
export const PINNED = `${BASE}@${digestOf(BASE, 0)}`;

const IGNORE = `.git
node_modules
dist
.env
**/*.log
Dockerfile
.dockerignore
`;

export const DOCKERIGNORE = IGNORE;

export const SOURCE_FIRST = `# syntax=docker/dockerfile:1
FROM ${BASE}
WORKDIR /app
COPY . .
RUN npm ci
RUN npm run build
ENV NODE_ENV=production
USER node
CMD ["node", "dist/server.js"]
`;

export const MANIFESTS_FIRST = `# syntax=docker/dockerfile:1
FROM ${BASE}
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build
ENV NODE_ENV=production
USER node
CMD ["node", "dist/server.js"]
`;

export const WITH_CACHE_MOUNT = `# syntax=docker/dockerfile:1
FROM ${BASE}
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci
COPY . .
RUN npm run build
ENV NODE_ENV=production
USER node
CMD ["node", "dist/server.js"]
`;

export function multiStage(runtimeBase: string, link: boolean): string {
  const l = link ? " --link" : "";
  return `# syntax=docker/dockerfile:1
FROM ${BASE} AS base
WORKDIR /app

FROM base AS deps
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

FROM deps AS build
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM deps AS test
COPY tsconfig.json ./
COPY src ./src
COPY test ./test
RUN npm test

FROM base AS prod-deps
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev

FROM ${runtimeBase} AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY${l} --from=prod-deps /app/node_modules ./node_modules
COPY${l} --from=build /app/dist ./dist
USER node
CMD ["node", "dist/server.js"]
`;
}

export const MULTI_STAGE = multiStage(BASE, false);
export const SHARED_BASE = multiStage(PLATFORM_BASE, true);
