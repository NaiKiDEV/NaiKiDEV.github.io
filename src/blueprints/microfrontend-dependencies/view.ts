import type { Cell, CellTone, Part, Row, View } from "../kit/types";
import { pagePart, type Area, type Page } from "../microfrontends/page";
import { axisPart, type Axis } from "./axis";
import { CELL_KB, NAMES, PARTS, REMOTES, sizeOf, versionOf, type Copy, type PartId, type Remote, type Result, type World } from "./model";
import { bounds } from "./semver";

const STOPS = ["18.2.0", "18.3.0", "18.3.1", "19.0.0", "19.1.0", "20.0.0"];
const HALL = ["ffsffsff", "sffsffsf", "fsffsffs", "ffsffsff", "sffsffsf"];

function toneOf(result: Result | undefined): CellTone | undefined {
  if (!result) return undefined;
  return result.failed ? "fail" : result.fits ? "ok" : "write";
}

function areaOf(w: World, part: Remote): Area {
  const result = w.results.get(part);
  const place = { id: part, at: part === "seats" ? ("left" as const) : ("right" as const), name: NAMES[part] };
  if (w.fallbacks.has(part)) return { ...place, state: "fallback", lines: [{ text: `Checkout needs React ${w.builds[part].range}` }] };
  if (!w.mounted.has(part) || !result) return { ...place, state: "empty" };
  const shown = { ...place, state: "shown" as const, version: `React ${result.version}`, tone: result.fits ? ("ok" as const) : ("write" as const) };
  return part === "seats" ? { ...shown, seats: HALL, lines: [{ text: "27 free" }] } : { ...shown, fields: ["Name", "Card"], action: "Pay" };
}

function pageOf(w: World): Page {
  const shell = w.mounted.has("shell") ? w.results.get("shell") : undefined;
  return {
    host: "tickets.example",
    path: "/events/12",
    shell: w.ready ? "Shell" : null,
    shellVersion: shell ? `React ${shell.version}` : undefined,
    shellTone: toneOf(shell),
    areas: w.ready ? REMOTES.map((p) => areaOf(w, p)) : [],
  };
}

function runsOn(w: World, part: PartId): string {
  const result = w.results.get(part);
  if (!result) return "";
  if (result.failed) return `not ${result.version}`;
  if (!result.fits) return `${result.version}, out of range`;
  if (result.from === "map") return result.version;
  return result.from === part ? `${result.version}, its own` : `${result.version}, ${NAMES[result.from]}'s`;
}

function buildView(w: World, part: PartId): Part[] {
  const build = w.builds[part];
  const changed: CellTone | undefined = w.changed === part ? "write" : undefined;
  const row = (key: string, value: string, tone?: CellTone): Row => ({ key, cells: [key, value], tone });
  const rows: Row[] = [row("accepts", build.strict ? `${build.range}, strict` : build.range, changed)];
  if (w.variant !== "importmap") rows.push(row("bundles", build.version, changed));
  rows.push(row("runs on", runsOn(w, part), toneOf(w.results.get(part))));
  return [{ kind: "rows", id: "build", columns: [{ w: 47 }, { w: 137, end: true }], rows }];
}

function cellsOf(copy: Copy): Cell[] {
  return Array.from({ length: sizeOf(copy.version) / CELL_KB }, (_, i) => ({ key: String(i), fill: copy.loaded ? "full" : copy.loading ? "half" : "dash", tone: copy.loaded ? (copy.version.startsWith("19") ? "write" : "read") : copy.loading ? "read" : "muted" }));
}

function copyView(copy: Copy, name: string, id: string): Part {
  const users = copy.users.map((p) => NAMES[p]);
  const count = copy.loaded ? (users.length > 1 ? `used by ${users.length} builds` : `used by ${users[0] ?? "none"}`) : copy.loading ? "downloading" : "not downloaded";
  return { kind: "cells", id, title: `${name}, ${sizeOf(copy.version)} kB`, count, cells: cellsOf(copy), size: { w: 8, h: 12 }, gap: 1.6 };
}

function axisOf(w: World): Axis {
  const provided = new Map(w.scope.all().map((p) => [p.version, p]));
  const picked = new Set([...w.picks.values()].filter((r) => !r.failed).map((r) => r.version));
  return {
    stops: STOPS.map((version) => {
      const by = provided.get(version);
      return { version, by: by ? NAMES[by.from] : undefined, picked: picked.has(version) };
    }),
    spans: PARTS.map((part) => {
      const { range } = w.builds[part];
      const { from, below } = bounds(range);
      const result = w.picks.get(part);
      return { name: NAMES[part], range, from, below, asked: Boolean(result), got: result?.version, tone: toneOf(result) };
    }),
  };
}

function mapView(w: World): Part[] {
  const used = new Set([...w.picks.values()].map((r) => r.version));
  const row = (key: string, who: string, url: string, scoped: boolean): Row => ({ key, cells: [who, "react", url], tone: used.has(versionOf(url)) ? (scoped ? "write" : "ok") : "strong" });
  const rows = [row("imports", "every module", w.map.imports.react!, false), ...Object.entries(w.map.scopes).map(([prefix, names]) => row(prefix, `modules in ${prefix}`, names.react!, true))];
  return [{ kind: "rows", id: "map", columns: [{ w: 156 }, { w: 60 }, { w: 200, end: true }], rows, max: 3 }];
}

const PAGE_H = { own: 236, shared: 129, singleton: 129, importmap: 129 };

export function view(w: World): View {
  const loaded = w.downloaded();
  const kb = loaded.reduce((sum, c) => sum + sizeOf(c.version), 0);
  const parts: Record<string, readonly Part[]> = {
    browser: [pagePart(pageOf(w), PAGE_H[w.variant]), { kind: "line", id: "total", text: "React downloaded", value: `${kb} kB`, tone: kb > 0 ? "strong" : "muted" }],
  };
  for (const p of PARTS) parts[p] = buildView(w, p);
  if (w.variant === "importmap") {
    parts.map = mapView(w);
    parts.cdn = [...w.files].map(([url, copy]) => copyView(copy, url, url));
    return parts;
  }
  for (const p of PARTS) parts[`fw-${p}`] = [copyView(w.copies[p], w.copies[p].version, "copy")];
  if (w.variant !== "own") parts.scope = [axisPart(axisOf(w))];
  return parts;
}
