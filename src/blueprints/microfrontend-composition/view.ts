import type { CellTone, LinePart, Part, Row, View } from "../kit/types";
import { pagePart, type Area, type Page, type Slot } from "../microfrontends/page";
import { shelfPart } from "../microfrontends/versions";
import { MANIFEST_PATH, NAMES, PARTS, ROUTES, entryPath, render, type File, type Mounted, type Outcome, type PartId, type Tab, type World } from "./model";

const HOST = "tickets.example";
const OUTCOMES: Readonly<Record<Outcome, string>> = { fetched: "200", "not-modified": "304", cached: "from cache", missing: "404" };

const newTone = (w: World, part: PartId, version: string): CellTone | undefined => (w.isFresh(part, version) ? "write" : undefined);

function areaOf(w: World, parts: readonly PartId[], part: PartId, mounted: Mounted | undefined, wanted: string | undefined): Area {
  const framed = w.variant === "iframe";
  const at: Slot = parts.length === 1 ? "all" : part === "events" ? (framed ? "tall" : "strip") : framed ? "under-tall" : "under";
  const place = { id: part, at, name: NAMES[part], address: framed && wanted ? entryPath("iframe", part, wanted) : undefined };
  if (mounted === undefined) return { ...place, state: "empty" };
  if (mounted === "fallback") return { ...place, version: wanted, state: "fallback", lines: [{ text: w.variant === "server" ? `${NAMES[part]} didn't answer` : `${NAMES[part]} didn't load` }] };
  const screen = render(part, mounted);
  return { ...place, version: mounted, tone: newTone(w, part, mounted), state: "shown", seats: screen.seats, fields: screen.fields, action: screen.fields ? "Pay" : undefined, lines: screen.seats ? [{ text: `${[...screen.seats.join("")].filter((c) => c === "f").length} free` }] : (screen.lines ?? []).map((text) => ({ text })) };
}

function wantedBy(w: World, tab: Tab, part: PartId): string | undefined {
  if (w.variant === "server") return w.manifest.current[part];
  if (w.variant === "iframe" && !tab.loading.has(part) && !tab.mounted.has(part)) return undefined;
  return tab.manifest?.[part];
}

function pageOf(w: World): Page {
  const { tab } = w;
  if (!tab) return { host: HOST, path: "", shell: null, areas: [] };
  const { parts } = tab.route;
  return { host: HOST, path: tab.path, shell: tab.ready ? "Shell" : null, areas: tab.ready ? parts.map((p) => areaOf(w, parts, p, tab.mounted.get(p), wantedBy(w, tab, p))) : [] };
}

function tabsView(w: World): Part {
  const rows: Row[] = w.tabs.map((tab, i) => {
    const shown = [...tab.mounted].map(([p, v]) => (v === "fallback" ? `no ${p}` : `${p} ${v}`)).join(", ");
    const last = i === w.tabs.length - 1;
    return { key: String(i), cells: [`tab ${i + 1}`, shown || "loading", w.tabs.length > 1 ? (last ? "new" : "still open") : ""], tone: last ? "strong" : "muted" };
  });
  return { kind: "rows", id: "tabs", columns: [{ w: 44 }, { w: 186 }, { w: 74, end: true }], rows, max: 2 };
}

function responseOf(w: World): Page {
  const { response } = w;
  if (!response) return { bare: true, host: "", path: "", shell: null, areas: [] };
  return { bare: true, host: "", path: "", shell: "Shell", areas: response.parts.map((p) => areaOf(w, response.parts, p, response.html.get(p), w.manifest.current[p])) };
}

function shellView(w: World): Part[] {
  if (w.variant === "server") return [pagePart(responseOf(w), 141, "response")];
  if (w.variant === "build") {
    const { installed, ranges } = w.shell;
    const rows: Row[] = PARTS.map((p) => {
      const version = installed?.parts[p] ?? "";
      return { key: p, cells: [p, ranges[p], version], tone: newTone(w, p, version) };
    });
    return [{ kind: "rows", id: "packages", columns: [{ w: 100, label: "package" }, { w: 90, label: "accepts" }, { w: 90, label: "installed", end: true }], rows, max: PARTS.length }];
  }
  const route = w.tab?.ready ? w.tab.route : undefined;
  return [{ kind: "rows", id: "routes", columns: [{ w: 170 }, { w: 134, end: true }], rows: ROUTES.map((r) => ({ key: r.pattern, cells: [r.pattern, r.parts.join(", ")], tone: r === route ? "read" : "muted" })) }];
}

function partView(w: World, part: PartId): Part[] {
  const tab = w.tab;
  const mounted = tab?.mounted.get(part);
  const failed = mounted === "fallback";
  if (w.variant === "build") {
    const version = w.shell.installed?.parts[part] ?? "";
    return [
      { kind: "line", id: "version", text: version, tone: newTone(w, part, version) },
      { kind: "line", id: "state", text: mounted ? "mounted" : "bundled", tone: mounted ? "ok" : "muted" },
    ];
  }
  if (w.variant === "server") {
    const version = w.manifest.current[part];
    const answer = w.response?.html.get(part);
    return [
      { kind: "line", id: "version", text: version, tone: newTone(w, part, version) },
      { kind: "line", id: "state", text: answer === "fallback" ? "no answer" : answer ? "HTML sent" : "running", tone: answer === "fallback" ? "fail" : answer ? "ok" : "muted" },
    ];
  }
  const version = failed ? (tab?.manifest?.[part] ?? "") : (mounted ?? "");
  const state = failed ? "failed" : mounted ? "mounted" : tab?.loading.has(part) ? "loading" : tab?.calls.get(part)?.unmount ? "unmounted" : "not loaded";
  const line: LinePart = { kind: "line", id: "state", text: state, tone: failed ? "fail" : mounted ? "ok" : state === "loading" ? "read" : "muted" };
  if (w.variant === "iframe") return [{ kind: "line", id: "version", text: version || "no frame", tone: version ? newTone(w, part, version) : "muted" }, line];
  const calls = tab?.calls.get(part);
  return [
    {
      kind: "rows",
      id: "calls",
      columns: [{ w: 62 }, { w: 14, end: true }],
      rows: (["bootstrap", "mount", "unmount"] as const).map((name) => ({ key: name, cells: [name, String(calls?.[name] ?? 0)], tone: calls?.[name] ? "strong" : "muted" })),
    },
    line,
  ];
}

function fileRow(w: World, file: File): Row {
  const outcome = w.outcomes.get(file.path);
  const fresh = [...w.fresh].some((name) => file.body === name) || w.shell.bundles.some((b) => file.path.includes(b.hash) && w.isFresh("seats", b.parts.seats));
  return { key: file.path, cells: [file.path, outcome ? OUTCOMES[outcome] : ""], tone: outcome === "missing" ? "fail" : fresh ? "write" : outcome ? "read" : "muted" };
}

function filesView(w: World): Part[] {
  const columns = [{ w: 222 }, { w: 82, end: true }];
  const group = (policy: "no-cache" | "immutable", max: number): Part => ({
    kind: "rows",
    id: policy,
    title: `Cache-Control: ${policy}`,
    columns,
    rows: w.cdn.list(policy).map((f) => fileRow(w, f)),
    max,
  });
  if (w.variant === "server") return [group("immutable", 4)];
  return [group("no-cache", 1), group("immutable", w.variant === "build" ? 2 : 5)];
}

function manifestView(w: World): Part[] {
  const outcome = w.outcomes.get(MANIFEST_PATH);
  const rows: Row[] = PARTS.map((p) => {
    const version = w.manifest.current[p];
    return { key: p, cells: [p, entryPath(w.variant, p, version)], tone: newTone(w, p, version) };
  });
  return [{ kind: "rows", id: w.variant === "server" ? "served" : "entries", title: w.variant === "server" ? undefined : "Cache-Control: no-cache", count: outcome ? OUTCOMES[outcome] : undefined, columns: [{ w: 82 }, { w: 222, end: true }], rows, max: PARTS.length }];
}

function jobView(w: World): Part[] {
  const { job } = w;
  const rows: Row[] = job
    ? [{ key: "title", cells: [`${job.title} seats ${job.version}`, ""], tone: "write" }, ...job.steps.map((s): Row => ({ key: s.name, cells: [s.name, s.done ? "done" : ""], tone: s.done ? undefined : "muted" }))]
    : [{ key: "idle", cells: ["idle", ""], tone: "muted" }];
  return [{ kind: "rows", id: "job", columns: [{ w: 240 }, { w: 64, end: true }], rows, max: w.variant === "build" ? 2 : 4 }];
}

function registryView(w: World): Part[] {
  const columns = PARTS.map((p) => w.registry.versions[p]);
  const rows = Array.from({ length: Math.max(...columns.map((c) => c.length)) }, (_, r) => ({
    whole: false,
    live: true,
    cells: PARTS.map((p, i) => {
      const version = columns[i]![r];
      return version ? { version, live: w.shell.installed?.parts[p] === version, tone: newTone(w, p, version) } : null;
    }),
  }));
  return [shelfPart({ columns: PARTS, rows }, 2, "packages")];
}

export function view(w: World): View {
  const parts: Record<string, readonly Part[]> = {
    browser: [pagePart(pageOf(w), 178), tabsView(w)],
    shell: shellView(w),
    cdn: filesView(w),
    pipeline: jobView(w),
  };
  for (const p of PARTS) parts[p] = partView(w, p);
  if (w.variant === "build") parts.registry = registryView(w);
  else parts.manifest = manifestView(w);
  return parts;
}
