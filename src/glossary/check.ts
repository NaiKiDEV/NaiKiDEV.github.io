import { existsSync, readFileSync } from "node:fs";
import { CATEGORIES, TERMS, glossaryProblems, linkIds, plain } from "./index.ts";

const only = process.argv.slice(2);
const root = new URL("../../", import.meta.url);
const brief = new URL(".local/glossary-brief.md", root);
const planned = existsSync(brief) ? [...readFileSync(brief, "utf8").matchAll(/^- ([a-z0-9-]+), /gm)].map((m) => m[1] as string) : [];
const known = new Set([...planned, ...TERMS.map((t) => t.id)]);

const PAGE_PATHS: Record<string, (slug: string) => string[]> = {
  post: (s) => [`src/content/posts/${s}.mdx`, `src/content/posts/${s}.md`],
  lesson: (s) => [`src/patterns/${s}/lesson.md`],
  blueprint: (s) => [`src/blueprints/${s}/blueprint.ts`],
  guide: (s) => [`src/guides/${s}/guide.ts`],
  tool: (s) => [`src/tools/${s}/tool.ts`],
  cutaway: (s) => [`src/cutaways/${s}/cutaway.ts`],
  system: (s) => [`src/systems/${s}/index.ts`],
  tradeoff: (s) => [`src/tradeoffs/${s}`],
  reading: (s) => [`src/reading/${s}`],
  grow: (s) => [`src/grow/${s}`],
  sheet: (s) => [`src/sheets/${s}`],
};

const CHARACTERS = /[–—…‘’“”←-⇿·×≈≤≥−   ]/;

const PHRASES = [
  "refers to",
  "is a term",
  "a term for",
  "in software engineering",
  "in software development",
  "in computer science",
  "powerful",
  "robust",
  "seamless",
  "leverage",
  "crucial",
  "key role",
  "plays a",
  "simply",
  "basically",
  "actually",
  "essentially",
  "it's worth",
  "various",
  "a wide range",
  "helps ensure",
  "ensures that",
  "allows developers",
  " you ",
  " your ",
  " we ",
  " i ",
];

const problems: string[] = glossaryProblems(known).filter((p) => only.length === 0 || TERMS.some((t) => only.includes(t.category) && p.includes(`"${t.id}"`)));
const report = (id: string, message: string): void => {
  problems.push(`${id}: ${message}`);
};

for (const t of TERMS) {
  if (only.length > 0 && !only.includes(t.category)) continue;
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(t.id)) report(t.id, "id must be kebab-case");
  if (planned.length > 0 && !planned.includes(t.id)) report(t.id, "id is not in the assigned list");
  const text = plain(t.text);
  const words = text.split(/\s+/).filter(Boolean).length;
  if (words < 10) report(t.id, `definition has ${words} words, fewer than 10`);
  if (words > 60) report(t.id, `definition has ${words} words, more than 60`);
  const sentences = text.split(/(?<=[.!?])\s+(?=[A-Z0-9`])/).length;
  if (sentences > 3) report(t.id, `definition has ${sentences} sentences, more than 3`);
  if (!/[.]$/.test(t.text.trim())) report(t.id, "definition must end with a full stop");
  const lower = ` ${text.toLowerCase()} `;
  for (const p of PHRASES) if (lower.includes(p)) report(t.id, `contains "${p.trim()}"`);
  for (const field of [t.term, t.full ?? "", t.text, ...(t.aka ?? [])]) if (CHARACTERS.test(field)) report(t.id, `non-keyboard character in "${field}"`);
  const links = linkIds(t.text);
  if (links.length > 3) report(t.id, `${links.length} inline links, more than 3`);
  if (new Set(links).size !== links.length) report(t.id, "links the same term twice");
  const see = t.see ?? [];
  if (see.length > 3) report(t.id, `${see.length} see-also terms, more than 3`);
  for (const id of see) if (links.includes(id)) report(t.id, `"${id}" is linked in the text and repeated in see`);
  for (const a of t.aka ?? []) if (a.toLowerCase() === t.term.toLowerCase()) report(t.id, `aka repeats the term "${a}"`);
  const pages = t.pages ?? [];
  if (pages.length > 3) report(t.id, `${pages.length} pages, more than 3`);
  for (const key of pages) {
    const [format, slug] = key.split(":");
    const paths = format && slug ? PAGE_PATHS[format]?.(slug) : undefined;
    if (!paths) report(t.id, `page key "${key}" has an unknown format`);
    else if (!paths.some((p) => existsSync(new URL(p, root)))) report(t.id, `page "${key}" not found`);
  }
}

const counts = CATEGORIES.map((c) => `${c.id} ${TERMS.filter((t) => t.category === c.id).length}`).join(", ");
console.log(`${TERMS.length} terms (${counts})`);
if (problems.length > 0) {
  console.log(problems.join("\n"));
  process.exit(1);
}
console.log("ok");
