import { formatSeconds, formatShare } from "./format";
import { createSim } from "./sim";
import type { Reading, Snapshot, SystemDef } from "./types";

const FAILING = 0.005;

interface Row {
  el: HTMLElement;
  key: HTMLElement;
  value: HTMLElement;
  last: string;
}

export interface Readouts<Setup> {
  setSetup(setup: Setup, people: number): void;
  update(snap: Snapshot): Set<string>;
  describe(present: ReadonlySet<string>): string;
}

function makeRow(host: HTMLElement): Row {
  const el = document.createElement("span");
  el.className = "sys-read";
  const key = document.createElement("span");
  key.className = "sys-read-k";
  const value = document.createElement("span");
  value.className = "sys-read-v";
  el.append(key, value);
  host.append(el);
  return { el, key, value, last: "" };
}

function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

function paintRow(row: Row, reading: Reading): void {
  const signature = `${reading.label ?? ""}|${reading.text}|${reading.tone ?? ""}`;
  if (signature === row.last) return;
  row.last = signature;
  setText(row.key, reading.label ?? "");
  setText(row.value, reading.text);
  row.el.dataset.tone = reading.tone ?? "";
}

export function createReadouts<Setup>(root: HTMLElement, def: SystemDef<Setup>, tags: ReadonlyMap<string, HTMLElement>): Readouts<Setup> {
  const rows = new Map<string, Row[]>();
  const said = new Map<string, string>();
  let setup: Setup | null = null;
  let people = 0;

  const cells = new Map<string, HTMLElement>();
  root.querySelectorAll<HTMLElement>("[data-cell]").forEach((el) => cells.set(el.dataset.cell ?? "", el));
  const blank = createSim(def.model.seed, def.model.pools).snapshot();

  function rowsFor(id: string, snap: Snapshot): { readings: readonly Reading[]; list: Row[] } | null {
    const read = def.model.readings[id];
    const host = tags.get(id)?.querySelector<HTMLElement>("[data-reads]");
    if (!read || !host || setup === null) return null;
    const readings = read(snap, setup, people);
    const list = rows.get(id) ?? [];
    while (list.length < readings.length) list.push(makeRow(host));
    rows.set(id, list);
    list.forEach((row, i) => (row.el.hidden = readings[i] === undefined));
    return { readings, list };
  }

  function ledger(snap: Snapshot): void {
    for (const row of def.ledger) {
      const stats = snap.tags[row.tag];
      const p50 = cells.get(`${row.tag}:p50`);
      const p95 = cells.get(`${row.tag}:p95`);
      const failed = cells.get(`${row.tag}:failed`);
      if (!stats || stats.count === 0) continue;
      if (p50) setText(p50, formatSeconds(stats.p50) || "none");
      if (p95) {
        setText(p95, formatSeconds(stats.p95) || "none");
        p95.classList.toggle("is-hot", row.slow !== undefined && stats.p95 > row.slow);
      }
      if (failed) {
        setText(failed, formatShare(stats.failed));
        failed.classList.toggle("is-hot", stats.failed > FAILING);
      }
    }
  }

  return {
    setSetup(next, count) {
      setup = next;
      people = count;
      for (const id of tags.keys()) {
        const found = rowsFor(id, blank);
        found?.readings.forEach((reading, i) => {
          const row = found.list[i];
          if (row.last === "") paintRow(row, reading);
        });
      }
    },
    update(snap) {
      const hot = new Set<string>();
      ledger(snap);
      for (const id of tags.keys()) {
        const found = rowsFor(id, snap);
        if (!found) continue;
        const { readings, list } = found;
        readings.forEach((reading, i) => paintRow(list[i], reading));
        said.set(id, readings.map((r) => `${r.label ?? ""} ${r.text}`.trim()).join(", "));
        if (readings.some((r) => r.tone === "hot")) hot.add(id);
      }
      return hot;
    },
    describe(present) {
      const parts = def.drawing.pieces.filter((p) => present.has(p.id));
      return parts.map((p) => (said.has(p.id) ? `${p.name}: ${said.get(p.id)}` : p.name)).join(". ");
    },
  };
}
