import { formatSeconds, formatShare } from "./format";
import type { Reading, Snapshot, SystemDef } from "./types";

const FAILING = 0.005;

interface Row {
  el: HTMLElement;
  key: HTMLElement;
  meter: HTMLElement;
  value: HTMLElement;
  last: string;
}

export interface Readouts<Setup> {
  setSetup(setup: Setup, people: number): void;
  update(snap: Snapshot): Set<string>;
}

function makeRow(host: HTMLElement): Row {
  const el = document.createElement("span");
  el.className = "sys-read";
  const key = document.createElement("span");
  key.className = "sys-read-k";
  const meter = document.createElement("span");
  meter.className = "sys-meter";
  const value = document.createElement("span");
  value.className = "sys-read-v";
  el.append(key, meter, value);
  host.append(el);
  return { el, key, meter, value, last: "" };
}

function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

function paintRow(row: Row, reading: Reading): void {
  const signature = `${reading.label ?? ""}|${reading.text}|${reading.tone ?? ""}|${reading.fill?.toFixed(2) ?? ""}`;
  if (signature === row.last) return;
  row.last = signature;
  setText(row.key, reading.label ?? "");
  setText(row.value, reading.text);
  row.el.dataset.tone = reading.tone ?? "";
  row.meter.hidden = reading.fill === undefined;
  if (reading.fill !== undefined) row.meter.style.setProperty("--fill", Math.min(Math.max(reading.fill, 0), 1).toFixed(3));
}

export function createReadouts<Setup>(root: HTMLElement, def: SystemDef<Setup>, tags: ReadonlyMap<string, HTMLElement>): Readouts<Setup> {
  const rows = new Map<string, Row[]>();
  let setup: Setup | null = null;
  let people = 0;

  const cells = new Map<string, HTMLElement>();
  root.querySelectorAll<HTMLElement>("[data-cell]").forEach((el) => cells.set(el.dataset.cell ?? "", el));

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
    },
    update(snap) {
      const hot = new Set<string>();
      ledger(snap);
      if (setup === null) return hot;
      for (const [id, el] of tags) {
        const read = def.model.readings[id];
        if (!read) continue;
        const readings = read(snap, setup, people);
        const host = el.querySelector<HTMLElement>("[data-reads]");
        if (!host) continue;
        const list = rows.get(id) ?? [];
        while (list.length < readings.length) list.push(makeRow(host));
        rows.set(id, list);
        list.forEach((row, i) => {
          const reading = readings[i];
          row.el.hidden = reading === undefined;
          if (reading) paintRow(row, reading);
        });
        if (readings.some((r) => r.tone === "hot")) hot.add(id);
      }
      return hot;
    },
  };
}
