import type { Pattern } from "../lib/content";
import { hasToken } from "./tokens";
import type { WindowId } from "./windows";

export const WINDOW_TITLES: Readonly<Record<WindowId, string>> = {
  preview: "Preview",
  editor: "Code",
  calls: "Calls",
  wire: "Network",
  layers: "Layers",
  panel: "Panel",
};

export function windowTitles(pattern: Pattern): Readonly<Record<WindowId, string>> {
  const panel = pattern.data.panel?.title;
  return panel ? { ...WINDOW_TITLES, panel } : WINDOW_TITLES;
}

export interface LessonFile {
  path: string;
  name: string;
  folder: string;
  code: string;
}

export interface Fragment {
  code: boolean;
  text: string;
}

const sources = import.meta.glob<string>("../patterns/*/example/**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true });
const LAYER_LABELS = ["presentation", "logic", "services", "server"];

function source(pattern: Pattern, path: string): string {
  const text = sources[`../patterns/${pattern.id}/example/${path}`];
  if (text === undefined) throw new Error(`Pattern "${pattern.id}" points at missing example code "${path}".`);
  return text.replace(/\r\n/g, "\n").trimEnd();
}

export function paragraphs(text: string | undefined): string[] {
  return (text ?? "")
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

export function inline(text: string): Fragment[] {
  return text.split("`").map((part, i) => ({ code: i % 2 === 1, text: part }));
}

export function termPieces(pattern: Pattern): Map<string, string> {
  if (!pattern.data.windows.includes("layers")) return new Map();
  return new Map(pattern.data.parts.flatMap((p) => [[p.label, p.id] as const, ...p.terms.map((t) => [t, p.id] as const)]));
}

export function codeTokens(pattern: Pattern): (text: string) => boolean {
  const { files } = pattern.data;
  const texts = files.map((path) => source(pattern, path));
  const known = new Map<string, boolean>();
  return (text) => {
    const cached = known.get(text);
    if (cached !== undefined) return cached;
    const found = files.some((path) => path === text || path.endsWith(`/${text}`)) || texts.some((code) => hasToken(code, text));
    known.set(text, found);
    return found;
  };
}

export function lessonFiles(pattern: Pattern): { files: LessonFile[]; folders: { folder: string; files: LessonFile[] }[]; firstFile: string } {
  const { data } = pattern;
  for (const s of data.steps) {
    if (s.file && !data.files.includes(s.file)) throw new Error(`Step "${s.title}" opens "${s.file}", which isn't in the pattern's files.`);
  }
  const files = data.files.map((path) => ({
    path,
    name: path.split("/").at(-1) ?? path,
    folder: path.split("/").slice(0, -1).join("/"),
    code: source(pattern, path),
  }));
  const folders = [...new Set(files.map((f) => f.folder))].map((folder) => ({ folder, files: files.filter((f) => f.folder === folder) }));
  const firstFile = data.steps.find((s) => s.file)?.file ?? files[0].path;
  return { files, folders, firstFile };
}

export function lessonDiagram(pattern: Pattern) {
  const { data } = pattern;
  const drawn = data.parts.filter((p) => p.col !== undefined && p.row !== undefined);
  const drawnIds = new Set(drawn.map((p) => p.id));
  return {
    nodes: drawn.map((p) => ({ id: p.id, label: p.label, sub: p.sub, col: p.col ?? 0, row: p.row ?? 0, shape: p.shape })),
    edges: data.edges.filter((e) => drawnIds.has(e.from) && drawnIds.has(e.to)),
    zones: data.zones,
  };
}

export function lessonJson(pattern: Pattern): string {
  const { data } = pattern;
  return JSON.stringify({
    slug: pattern.id,
    labels: data.parts.filter((p) => LAYER_LABELS.includes(p.id)).map((p) => ({ id: p.id, text: p.label })),
    parts: data.parts.map((p) => ({ id: p.id, label: p.label })),
    windows: data.windows,
    introFocus: data.introFocus,
    steps: data.steps.map((s) => ({ focus: s.focus, file: s.file ?? null, lines: s.lines, play: s.play ?? null, touches: s.touches })),
  }).replace(/</g, "\\u003c");
}
