import type { Cell, CellTone, Part, Row, View } from "../kit/types";
import { pagePart, type Area, type Page } from "../microfrontends/page";
import { NAMES, SEATS, type PartName, type SeatMap, type ShellState, type World } from "./model";

const HOSTS = { customer: "tickets.example", office: "staff.example" };
const SHELLS = { customer: "Shell", office: "Box office" };
const HALL = ["A", "B", "C", "D"];

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

function hall(s: ShellState, map: SeatMap): string[] {
  const seat = (id: string): string => {
    const holder = map.get(id);
    if (holder === s.def.user) return "h";
    return SEATS.includes(id) && !holder ? "f" : "s";
  };
  return HALL.map((row) => Array.from({ length: 10 }, (_, i) => `${i === 5 ? " " : ""}${seat(`${row}${i + 1}`)}`).join(""));
}

function mainArea(w: World, s: ShellState): Area[] {
  if (!s.route || !s.manifest) return [];
  const { part } = s.route;
  const place = { id: part, at: "all" as const, name: NAMES[part] };
  if (s.failed === part) return [{ ...place, state: "fallback", lines: [{ text: `${NAMES[part]} didn't load` }] }];
  if (s.main?.part !== part) return [{ ...place, state: "empty" }];
  const shown = { ...place, state: "shown" as const, version: s.manifest[part].version };
  if (part === "checkout") {
    const hold = s.held.find((h) => h.id === s.main?.rest);
    return [{ ...shown, lines: hold ? [{ text: `Seat ${hold.seat}, hold ${hold.id}` }] : [], fields: w.variant === "shells" ? ["Card"] : ["Name", "Card"], action: "Pay" }];
  }
  if (!s.map) return [shown];
  const mine = s.held.map((h) => h.seat).join(", ");
  return [{ ...shown, seats: hall(s, s.map), lines: [{ text: `${SEATS.length - s.map.size} free` }, ...(mine ? [{ text: `${mine} held`, tone: "write" as const }] : [])] }];
}

function pageOf(w: World, s: ShellState): Page {
  const areas = mainArea(w, s);
  if (s.def.header && s.manifest) {
    const stale = w.stale(s);
    areas.push({ id: "basket", at: "header", name: "Basket", state: s.basket ? "shown" : "empty", lines: s.basket ? [{ text: plural(s.basket.length, "seat"), tone: stale ? "fail" : s.basket.length > 0 ? "ok" : "strong" }] : [] });
  }
  const hit = s.route && s.path.startsWith(s.route.base) ? ([0, s.route.base.length] as const) : undefined;
  return { host: HOSTS[s.def.id], path: s.path, hit, shell: s.manifest ? SHELLS[s.def.id] : null, areas };
}

function routerView(s: ShellState, narrow: boolean): Part[] {
  const rows = s.def.routes.map((r): Row => {
    const on = s.route?.base === r.prefix;
    const tone: CellTone = !on ? "muted" : s.failed === r.part ? "fail" : s.main?.part === r.part ? "ok" : "read";
    const cells = narrow ? [r.prefix, NAMES[r.part]] : [r.prefix, NAMES[r.part], on ? `base ${r.prefix}` : "", on && s.route?.rest ? `rest ${s.route.rest}` : ""];
    return { key: r.prefix, cells, tone };
  });
  const columns = narrow ? [{ w: 72 }, { w: 60, end: true }] : [{ w: 78 }, { w: 66 }, { w: 110 }, { w: 66, end: true }];
  return [{ kind: "rows", id: "routes", columns, rows }];
}

function sessionView(s: ShellState, inner: number): Part[] {
  const { session } = s;
  const rows: Row[] = [
    { key: "token", cells: ["token", session.token ?? (session.refreshing ? "waiting" : "none")], tone: session.token ? "ok" : session.refreshing ? "write" : "muted" },
    { key: "asks", cells: ["asks", String(session.asks)], tone: session.asks > 0 ? "strong" : "muted" },
    { key: "refreshes", cells: ["refreshes", String(session.refreshes)], tone: session.refreshes > 0 ? "strong" : "muted" },
  ];
  return [{ kind: "rows", id: "session", columns: [{ w: 62 }, { w: inner - 62, end: true }], rows }];
}

function manifestView(w: World, narrow: boolean): Part[] {
  const shells = [w.customer, w.office];
  const read = shells.some((s) => s.manifest);
  const rows = (Object.keys(w.manifest) as PartName[]).map((part): Row => {
    const { file, version } = w.manifest[part];
    const failed = shells.some((s) => s.missing === part);
    const loaded = shells.some((s) => s.loaded.has(part));
    return { key: part, cells: narrow ? [file] : [NAMES[part], file, failed ? "404" : version], tone: failed ? "fail" : loaded ? "ok" : read ? "strong" : "muted" };
  });
  return [{ kind: "rows", id: "files", columns: narrow ? [{ w: 110 }] : [{ w: 90 }, { w: 140 }, { w: 76, end: true }], rows }];
}

const pair = (key: string, value: string, tone?: CellTone): Row => ({ key, cells: [key, value], tone: value ? tone : "muted" });

function partView(s: ShellState, part: PartName, inner: number): Part[] {
  const main = s.main?.part === part ? s.main : null;
  const failed = s.missing === part;
  const rows = [pair("base", main?.base ?? (failed ? (s.route?.base ?? "") : ""), failed ? "fail" : "ok"), pair("rest", main?.rest ?? "", "ok")];
  if (part === "seats") rows.push(pair("holds", main ? s.held.map((h) => h.seat).join(", ") : "", "write"));
  else rows.push(pair("load", failed ? "404" : s.loaded.has(part) ? "done" : "", failed ? "fail" : "ok"));
  return [{ kind: "rows", id: "part", columns: [{ w: 40 }, { w: inner - 40, end: true }], rows }];
}

function hostedView(w: World, part: PartName): Part[] {
  const at = (s: ShellState): string => (s.main?.part === part ? s.main.base + s.main.rest : "");
  const sent = part === "seats" ? w.office.channel.last : null;
  const rows = [pair("Shell", at(w.customer), "ok"), pair("Box office", at(w.office), "ok"), pair("release", w.manifest[part].version, w.customer.loaded.has(part) || w.office.loaded.has(part) ? "strong" : "muted")];
  if (part === "seats") rows.push(pair("seat-held", sent ? `heard by ${sent.heard}` : "", "event"));
  return [{ kind: "rows", id: "part", columns: [{ w: 68 }, { w: 80, end: true }], rows }];
}

const SOURCE = { url: "Tickets API", store: "cart.seats", events: "Tickets API", shells: "" };

function basketView(w: World, s: ShellState): Part[] {
  const stale = w.stale(s);
  const heard = Boolean(s.channel.last && s.basket?.includes(s.channel.last.message.seat));
  const rows = [
    pair("shows", s.basket ? plural(s.basket.length, "seat") : "", stale ? "fail" : "ok"),
    pair("from", s.basket ? (heard ? "seat-held v1" : SOURCE[w.variant]) : "", heard ? "event" : "strong"),
    pair("API has", s.basket && s.session.token ? plural(w.api.basket(s.session.token).length, "seat") : "", stale ? "write" : "strong"),
  ];
  return [{ kind: "rows", id: "basket", columns: [{ w: 50 }, { w: 82, end: true }], rows }];
}

function storeView(s: ShellState): Part[] {
  const value = (v: readonly string[] | undefined): string => (v ? v.join(", ") || "empty" : "not set");
  const { cart, seats } = s.store;
  const rows: Row[] = [
    { key: "cart.seats", cells: ["cart.seats", value(cart?.seats)], tone: cart ? "read" : "muted" },
    { key: "seats.holds", cells: ["seats.holds", value(seats?.holds)], tone: seats ? "write" : "muted" },
  ];
  return [{ kind: "rows", id: "store", columns: [{ w: 76 }, { w: 52, end: true }], rows }];
}

function channelView(s: ShellState): Part[] {
  const last = s.channel.last?.message;
  const rows: Row[] = [
    { key: "subscribers", cells: ["heard by", s.channel.subscribers.map((x) => NAMES[x.name]).join(", ") || "nobody"], tone: s.channel.subscribers.length > 0 ? "strong" : "muted" },
    { key: "last", cells: [last ? `${last.type} v${last.version}` : "no message", last?.seat ?? ""], tone: last ? "event" : "muted" },
  ];
  return [{ kind: "rows", id: "channel", columns: [{ w: 84 }, { w: 44, end: true }], rows }];
}

function apiView(w: World): Part[] {
  const cells = SEATS.map((seat): Cell => ({ key: seat, text: seat, fill: w.api.holderOf(seat) ? "full" : "empty", tone: w.api.holderOf(seat) ? "write" : undefined }));
  return [{ kind: "cells", id: "holds", title: "Holds", count: `${w.api.free()} free`, cells, size: { w: 36, h: 16 }, gap: 6 }];
}

export function view(w: World): View {
  const shared: View = { idp: [{ kind: "rows", id: "idp", columns: [{ w: 92 }, { w: w.variant === "shells" ? 20 : 214, end: true }], rows: [{ key: "issued", cells: ["tokens issued", String(w.idp.issued)], tone: w.idp.issued > 0 ? "strong" : "muted" }] }], api: apiView(w) };
  if (w.variant === "shells") {
    return {
      ...shared,
      browser: [pagePart(pageOf(w, w.customer), 131)],
      obrowser: [pagePart(pageOf(w, w.office), 131)],
      manifest: manifestView(w, true),
      router: routerView(w.customer, true),
      orouter: routerView(w.office, true),
      osession: sessionView(w.office, 112),
      seats: hostedView(w, "seats"),
      checkout: hostedView(w, "checkout"),
      account: partView(w.customer, "account", 106),
    };
  }
  const s = w.customer;
  const parts: View = {
    ...shared,
    browser: [pagePart(pageOf(w, s), 158)],
    manifest: manifestView(w, false),
    router: routerView(s, false),
    session: sessionView(s, 294),
    seats: partView(s, "seats", w.variant === "url" ? 144 : 116),
    checkout: partView(s, "checkout", 128),
    account: partView(s, "account", 128),
    basket: basketView(w, s),
  };
  if (w.variant === "store") return { ...parts, store: storeView(s) };
  return w.variant === "events" ? { ...parts, channel: channelView(s) } : parts;
}
