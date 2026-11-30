import { getCollection, type CollectionEntry } from "astro:content";

export type Project = CollectionEntry<"projects">;
export type Post = CollectionEntry<"posts">;

export async function getProjects(): Promise<Project[]> {
  const projects = await getCollection("projects");
  return projects.toSorted((a, b) => a.data.order - b.data.order);
}

const SHOW_DRAFTS = import.meta.env.DEV || import.meta.env.SHOW_DRAFTS === "true";

export async function getPosts(): Promise<Post[]> {
  const posts = await getCollection("posts", (post) => SHOW_DRAFTS || !post.data.draft);
  return posts.toSorted((a, b) => b.data.date.getTime() - a.data.date.getTime());
}

const DATE = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" });

export function formatDate(date: Date): string {
  return DATE.format(date);
}
