import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";
import { TOPIC_IDS } from "./data/topics";

const shot = z.object({
  src: z.string(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  alt: z.string(),
});

const diagram = z.object({
  nodes: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      sub: z.string().optional(),
      role: z.string().optional(),
      col: z.number().int().min(0),
      row: z.number().int().min(0),
      shape: z.enum(["box", "core", "store", "external"]).default("box"),
    }),
  ),
  edges: z.array(
    z.object({
      from: z.string(),
      to: z.string(),
      label: z.string().optional(),
      kind: z.enum(["call", "event"]).default("call"),
    }),
  ),
});

const decision = z.object({
  title: z.string(),
  body: z.string(),
  touches: z.array(z.string()).default([]),
});

const projects = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/projects" }),
  schema: z.object({
    title: z.string(),
    summary: z.string(),
    kind: z.string(),
    order: z.number(),
    note: z.string().optional(),
    stack: z.array(z.string()),
    links: z.object({ source: z.url().optional(), docs: z.url().optional(), npm: z.url().optional() }).default({}),
    shots: z.array(shot).min(1),
    intro: z.string().optional(),
    diagram: diagram.optional(),
    decisions: z.array(decision).default([]),
    facts: z.array(z.string()).default([]),
  }),
});

const posts = defineCollection({
  loader: glob({ pattern: "**/*.{md,mdx}", base: "./src/content/posts" }),
  schema: z.object({
    title: z.string(),
    short: z.string().optional(),
    date: z.coerce.date(),
    summary: z.string(),
    tags: z.array(z.string()).default([]),
    topics: z.array(z.enum(TOPIC_IDS)).default([]),
    draft: z.boolean().default(false),
  }),
});

const part = z.object({
  id: z.string(),
  label: z.string(),
  sub: z.string().optional(),
  role: z.string().optional(),
  col: z.number().int().min(0).optional(),
  row: z.number().int().min(0).optional(),
  shape: z.enum(["box", "core", "store", "external"]).default("box"),
  terms: z.array(z.string()).default([]),
});

const windowId = z.enum(["preview", "editor", "calls", "layers", "wire", "panel"]);

const step = z.object({
  title: z.string(),
  body: z.string(),
  detail: z.string().optional(),
  focus: z.array(windowId).min(1),
  file: z.string().optional(),
  lines: z.array(z.tuple([z.number().int().min(1), z.number().int().min(1)])).default([]),
  play: z.string().optional(),
  touches: z.array(z.string()).default([]),
});

const patterns = defineCollection({
  loader: glob({ pattern: "*/lesson.md", base: "./src/patterns", generateId: ({ entry }) => entry.split("/")[0] }),
  schema: z.object({
    title: z.string(),
    summary: z.string(),
    area: z.enum(["frontend", "backend", "games", "cli"]),
    order: z.number(),
    intro: z.string(),
    parts: z.array(part),
    edges: z.array(diagram.shape.edges.element).default([]),
    zones: z.array(z.object({ label: z.string(), nodes: z.array(z.string()) })).default([]),
    files: z.array(z.string()).min(1),
    windows: z.array(windowId).default(["preview", "editor", "calls", "layers"]),
    panel: z.object({ title: z.string() }).optional(),
    introFocus: z.array(windowId).min(1).default(["layers", "preview"]),
    columns: z.tuple([z.string(), z.string(), z.string(), z.string()]).default(["Presentation", "Business logic", "Services", "Server"]),
    steps: z.array(step).min(1),
    topics: z.array(z.enum(TOPIC_IDS)).default([]),
    draft: z.boolean().default(false),
  }),
});

export const collections = { projects, posts, patterns };
