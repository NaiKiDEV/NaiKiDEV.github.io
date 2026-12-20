import type { Category, CategoryId, Term } from "./types.ts";
import architecture from "./terms/architecture.ts";
import domain from "./terms/domain.ts";
import data from "./terms/data.ts";
import caching from "./terms/caching.ts";
import messaging from "./terms/messaging.ts";
import reliability from "./terms/reliability.ts";
import concurrency from "./terms/concurrency.ts";
import networking from "./terms/networking.ts";
import security from "./terms/security.ts";
import languages from "./terms/languages.ts";
import frontend from "./terms/frontend.ts";
import testing from "./terms/testing.ts";
import delivery from "./terms/delivery.ts";
import games from "./terms/games.ts";
import llm from "./terms/llm.ts";

export type { Category, CategoryId, Term };

export const GLOSSARY = {
  title: "Software engineering glossary",
  summary: "Short definitions of common software engineering terms, grouped by category.",
} as const;

export const CATEGORIES: readonly Category[] = [
  { id: "architecture", title: "Architecture" },
  { id: "domain", title: "Domain modelling" },
  { id: "data", title: "Data and storage" },
  { id: "caching", title: "Caching" },
  { id: "messaging", title: "Messaging and events" },
  { id: "reliability", title: "Reliability" },
  { id: "concurrency", title: "Concurrency and async" },
  { id: "networking", title: "Networking and HTTP" },
  { id: "security", title: "Security" },
  { id: "languages", title: "Languages and types" },
  { id: "frontend", title: "Frontend" },
  { id: "testing", title: "Testing" },
  { id: "delivery", title: "Delivery and operations" },
  { id: "games", title: "Games and graphics" },
  { id: "llm", title: "LLM applications" },
];

const SOURCES: Record<CategoryId, readonly Term[]> = {
  architecture,
  domain,
  data,
  caching,
  messaging,
  reliability,
  concurrency,
  networking,
  security,
  languages,
  frontend,
  testing,
  delivery,
  games,
  llm,
};

export interface GlossaryTerm extends Term {
  category: CategoryId;
  letter: string;
}

export type Piece = { kind: "text"; value: string } | { kind: "code"; value: string } | { kind: "link"; id: string; value: string };

export const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

const MARKUP = /\[\[([a-z0-9-]+)(?:\|([^\]]+))?\]\]|`([^`]+)`/g;

function letterOf(term: string): string {
  const first = term.trim().charAt(0).toUpperCase();
  return LETTERS.includes(first) ? first : "#";
}

function sortKey(term: string): string {
  return term.toLowerCase().replace(/[^a-z0-9 ]+/g, "");
}

export function linkIds(text: string): string[] {
  return [...text.matchAll(MARKUP)].filter((m) => m[1]).map((m) => m[1] as string);
}

export const TERMS: readonly GlossaryTerm[] = CATEGORIES.flatMap((c) => SOURCES[c.id].map((t) => ({ ...t, category: c.id, letter: letterOf(t.term) }))).sort((a, b) =>
  sortKey(a.term).localeCompare(sortKey(b.term), "en"),
);

const BY_ID = new Map(TERMS.map((t) => [t.id, t]));

export function findTerm(id: string): GlossaryTerm | undefined {
  return BY_ID.get(id);
}

export function termById(id: string): GlossaryTerm {
  const t = BY_ID.get(id);
  if (!t) throw new Error(`Glossary: no term "${id}".`);
  return t;
}

export function glossaryProblems(known: ReadonlySet<string> = new Set(BY_ID.keys())): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const t of TERMS) {
    if (seen.has(t.id)) problems.push(`duplicate id "${t.id}"`);
    seen.add(t.id);
  }
  for (const t of TERMS) {
    for (const id of linkIds(t.text)) {
      if (!known.has(id)) problems.push(`"${t.id}" links to unknown term "${id}"`);
      if (id === t.id) problems.push(`"${t.id}" links to itself`);
    }
    for (const id of t.see ?? []) {
      if (!known.has(id)) problems.push(`"${t.id}" sees unknown term "${id}"`);
      if (id === t.id) problems.push(`"${t.id}" sees itself`);
    }
  }
  return problems;
}

export function pieces(text: string): Piece[] {
  const out: Piece[] = [];
  let last = 0;
  for (const m of text.matchAll(MARKUP)) {
    const at = m.index ?? 0;
    if (at > last) out.push({ kind: "text", value: text.slice(last, at) });
    if (m[1]) out.push({ kind: "link", id: m[1], value: m[2] ?? findTerm(m[1])?.term ?? m[1] });
    else out.push({ kind: "code", value: m[3] ?? "" });
    last = at + m[0].length;
  }
  if (last < text.length) out.push({ kind: "text", value: text.slice(last) });
  return out;
}

export function plain(text: string): string {
  return pieces(text)
    .map((p) => p.value)
    .join("");
}
