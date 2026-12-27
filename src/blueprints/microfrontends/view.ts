import type { CellTone, LinePart, Part, Row, View } from "../kit/types";
import { axes } from "./layout";
import { PARTS, matchedLength, type PartId, type Route, type Shell, type ShellId, type World } from "./model";
import { pagePart, type Area, type Line, type Page, type Slot } from "./page";
import { routesPart } from "./routes";
import { shelfPart, type Shelf } from "./versions";

const NAMES: Readonly<Record<PartId, string>> = { events: "Events", seats: "Seats", checkout: "Checkout", account: "Account" };
const SHELL_NAMES: Readonly<Record<ShellId, string>> = { shell: "Shell", boxoffice: "Box office" };
const HOSTS: Readonly<Record<ShellId, string>> = { shell: "tickets.example", boxoffice: "staff.example" };
const PLACES: Readonly<Record<PartId, Slot>> = { account: "header", events: "strip", seats: "under-left", checkout: "under-right" };

const newTone = (w: World, part: PartId | "app", version: string): CellTone | undefined => (w.isFresh(part, version) ? "write" : undefined);

function linesOf(w: World, shell: Shell, part: PartId): Line[] {
  const screen = shell.screens.get(part);
  if (part === "events") return screen ? [{ text: screen.title ?? "" }, { text: screen.when ?? "" }] : [];
  if (part === "seats") {
    if (!screen) return [];
    return [{ text: `${screen.free} free` }, ...(screen.held ?? []).map((seat): Line => ({ text: `${seat} held`, tone: "write" }))];
  }
  if (part === "checkout" && w.variant === "fragments") return w.basket.length === 0 ? [{ text: "Empty", tone: "muted" }] : w.basket.map((seat) => ({ text: `Seat ${seat}`, tone: "write" }));
  if (part === "checkout") return screen?.held?.length ? screen.held.map((seat) => ({ text: `Seat ${seat}`, value: "held", tone: "write" })) : [{ text: "No seat held", tone: "muted" }];
  return [];
}

function areaOf(w: World, shell: Shell, part: PartId, alone: boolean): Area {
  const place = { id: part, at: alone ? ("all" as const) : PLACES[part], name: part === "checkout" && w.variant === "fragments" ? "Basket" : NAMES[part] };
  const failed = shell.failed.get(part);
  if (failed) return { ...place, version: failed.version, state: "fallback", lines: [{ text: `${NAMES[part]} ${failed.why}` }] };
  const build = shell.loaded.get(part);
  if (!shell.mounted.has(part) || !build) return { ...place, state: "empty" };
  return { ...place, version: build.version, tone: newTone(w, part, build.version), state: "shown", seats: shell.screens.get(part)?.seats, lines: linesOf(w, shell, part), ...(part === "checkout" && alone ? { fields: build.form, action: "Pay" } : {}) };
}

function pageOf(w: World, id: ShellId): Page {
  const shell = w.shells[id];
  const found: Route | undefined = shell.route;
  const app = w.variant === "one" && w.appLoaded ? w.appLoaded : undefined;
  return {
    host: HOSTS[id],
    path: shell.path,
    hit: found ? [0, matchedLength(found, shell.path)] : undefined,
    shell: shell.ready ? SHELL_NAMES[id] : null,
    shellVersion: app,
    shellTone: app ? newTone(w, "app", app) : undefined,
    areas: (found?.parts ?? []).map((p) => areaOf(w, shell, p, found?.parts.length === 1)),
  };
}

function stateIn(shell: Shell, part: PartId): { text: string; tone: CellTone } {
  if (shell.failed.has(part)) return { text: "failed", tone: "fail" };
  if (shell.mounted.has(part)) return { text: "mounted", tone: "ok" };
  if (shell.loading.has(part)) return { text: "loading", tone: "read" };
  return { text: shell.loaded.has(part) ? "loaded" : "not loaded", tone: "muted" };
}

function partView(w: World, part: PartId): Part[] {
  const { shell, boxoffice } = w.shells;
  const version = shell.failed.get(part)?.version ?? shell.loaded.get(part)?.version ?? w.current(part);
  const customer = stateIn(shell, part);
  const line = (id: string, text: string, value: string, tone: CellTone): LinePart => ({ kind: "line", id, text, value, tone });
  if (w.variant === "one") {
    return [
      line("state", version, customer.text === "mounted" ? "on the page" : customer.text === "failed" ? "failed" : "", customer.tone),
      { kind: "line", id: "app", text: `app ${w.app().version}`, tone: newTone(w, "app", w.app().version) ?? "muted" },
    ];
  }
  if (w.variant === "shells") {
    if (part === "events" || part === "account") return [line("state", version, customer.text, customer.tone)];
    const clerk = stateIn(boxoffice, part);
    return [{ kind: "line", id: "version", text: version, tone: newTone(w, part, version) }, line("customer", "customer", customer.text, customer.tone), line("staff", "box office", clerk.text, clerk.tone)];
  }
  const state = line("state", version, customer.text, customer.tone);
  if (w.variant === "vertical") return [state];
  if (part === "seats") {
    const held = shell.screens.get("seats")?.held ?? [];
    return [state, line("held", "own holds", held.length ? held.join(", ") : "none", held.length ? "write" : "muted")];
  }
  if (part === "checkout") {
    const heard = w.channel.count("seat-held");
    return [state, line("basket", "basket", w.basket.length ? w.basket.join(", ") : "empty", w.basket.length ? "write" : "muted"), line("listens", "listens", heard ? "seat held" : "no", heard ? "event" : "muted")];
  }
  return [state];
}

function filesView(w: World): Shelf {
  if (w.variant === "one") {
    const live = w.app().version;
    return {
      columns: PARTS,
      rows: w.bundles.map((b) => ({
        label: b.version,
        whole: true,
        live: b.version === live,
        tone: newTone(w, "app", b.version),
        cells: PARTS.map((p) => ({ version: b.modules.get(p)!.version, live: b.version === live, tone: newTone(w, p, b.modules.get(p)!.version) })),
      })),
    };
  }
  const columns = PARTS.map((p) => w.versions(p));
  return {
    columns: PARTS,
    rows: Array.from({ length: Math.max(...columns.map((c) => c.length)) }, (_, r) => ({
      whole: false,
      live: true,
      cells: PARTS.map((p, i) => {
        const version = columns[i]![r];
        return version ? { version, live: w.manifest.get(p)!.version === version, tone: newTone(w, p, version) } : null;
      }),
    })),
  };
}

function fileRows(w: World): Part[] {
  const rows: Row[] = [...w.files.values()]
    .sort((a, b) => PARTS.indexOf(a.part) - PARTS.indexOf(b.part))
    .map((b) => ({ key: `${b.part}@${b.version}`, cells: [b.part, b.version], tone: newTone(w, b.part, b.version) }));
  return [{ kind: "rows", id: "files", columns: [{ w: 58 }, { w: 36, end: true }], rows, max: 5 }];
}

function manifestView(w: World): Part[] {
  const rows: Row[] = PARTS.map((p) => {
    const { version } = w.manifest.get(p)!;
    return { key: p, cells: [p, version], tone: newTone(w, p, version) };
  });
  return [{ kind: "rows", id: "entries", columns: [{ w: 58 }, { w: 38, end: true }], rows, max: PARTS.length }];
}

function jobView(w: World): Part[] {
  const { job } = w;
  const text = job ? `${job.what} ${job.version}` : "idle";
  if (w.variant !== "one") return [{ kind: "line", id: "job", text, tone: job ? "write" : "muted" }];
  return [{ kind: "line", id: "job", text, value: job ? `${PARTS.length} modules` : "", tone: job ? "write" : "muted" }];
}

function shellView(w: World, id: ShellId): Part[] {
  const shell = w.shells[id];
  const found = shell.route;
  if (w.variant === "shells") {
    return [{ kind: "rows", id: "routes", columns: [{ w: 122 }, { w: 58, end: true }], rows: shell.routes.map((r) => ({ key: r.prefix, cells: [r.prefix, r.parts.join(", ")], tone: r === found ? "read" : "muted" })) }];
  }
  return [routesPart({ rows: shell.routes.map((r) => ({ path: r.prefix, on: r === found, parts: PARTS.map((p) => r.parts.includes(p)) })), axes: axes(w.variant) })];
}

const PAGE_H = { one: 175, vertical: 175, fragments: 175, shells: 139 };

export function view(w: World): View {
  const parts: Record<string, readonly Part[]> = {
    browser: [pagePart(pageOf(w, "shell"), PAGE_H[w.variant])],
    pipeline: jobView(w),
    cdn: w.variant === "shells" ? fileRows(w) : [shelfPart(filesView(w), 2)],
    shell: shellView(w, "shell"),
  };
  for (const p of PARTS) parts[p] = partView(w, p);
  if (w.variant !== "one") parts.manifest = manifestView(w);
  if (w.variant === "shells") {
    parts.clerk = [pagePart(pageOf(w, "boxoffice"), PAGE_H.shells)];
    parts.boxoffice = shellView(w, "boxoffice");
  }
  return parts;
}
