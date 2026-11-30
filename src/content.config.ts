import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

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
    figure: z.enum(["pipeline", "renders"]).optional(),
    date: z.coerce.date(),
    summary: z.string(),
    tags: z.array(z.string()).default([]),
    draft: z.boolean().default(false),
  }),
});

export const collections = { projects, posts };
