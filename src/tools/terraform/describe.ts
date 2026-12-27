import type { Row } from "./compare.ts";
import type { Headings } from "./frame-view.ts";
import type { Scene } from "./scene.ts";

export interface Marks {
  readonly lines: readonly number[];
  readonly rows: Set<string>;
}

function blockLines(source: readonly string[], name: string): number[] {
  const found: number[] = [];
  let open = false;
  source.forEach((line, i) => {
    if (!open && (line.startsWith(`${name} {`) || line.startsWith(`${name} "`))) open = true;
    if (open) found.push(i + 1);
    if (open && line === "}") open = false;
  });
  return found;
}

function madeBy(block: string, r: Row): boolean {
  if (block === "moved") return r.join === "moved";
  if (block === "import") return r.join === "import";
  return block === "removed" && r.action === "forget";
}

export function marksFor(rows: readonly Row[], text: string, chosen: string, ids: readonly string[]): Marks {
  const source = text.split("\n");
  const lines = new Set<number>();
  const lit = new Set<string>();
  const own = rows.filter((r) => r.band === 0);
  const cover = (r: Row | undefined): void => {
    if (r?.lines) for (let l = r.lines[0]; l <= r.lines[1]; l++) lines.add(l);
  };
  cover(own.find((r) => r.key === chosen));
  for (const id of ids) {
    const at = id.indexOf(":");
    const kind = id.slice(0, at);
    const value = id.slice(at + 1);
    if (kind === "res" || kind === "action") {
      for (const r of own) {
        if ((kind === "res" ? r.address : r.action) !== value) continue;
        lit.add(r.key);
        cover(r);
      }
    } else if (kind === "line") {
      source.forEach((t, i) => {
        if (t.includes(value)) lines.add(i + 1);
      });
    } else if (kind === "block") {
      for (const l of blockLines(source, value)) lines.add(l);
      for (const r of own) if (madeBy(value, r)) lit.add(r.key);
    }
  }
  return { lines: [...lines].sort((a, b) => a - b), rows: lit };
}

export function firstRow(rows: readonly Row[]): string {
  const own = rows.filter((r) => r.band === 0);
  const row = own.find((r) => r.action !== "none" && r.action !== "noop") ?? own.find((r) => r.drift.length) ?? own.find((r) => r.mode === "managed") ?? rows[0];
  return row?.key ?? "";
}

export function headingsOf(scene: Scene, file: string, serial: number, lock: string): Headings {
  const error = scene.main.plan.errors[0];
  const split = scene.bands.length > 1;
  const drifted = scene.rows.filter((r) => r.band === 0 && (r.drift.length || r.lost)).length;
  const free = scene.rows.filter((r) => r.real?.look === "free" && r.real.tag === "").length;
  const shown = scene.bands.at(-1)?.serial ?? serial;
  return {
    config: error ? { text: error.line ? `error, line ${error.line}` : "error", tone: "error" } : { text: split ? "" : file, tone: "plain" },
    state: lock ? { text: `serial ${shown}, ${lock}`, tone: "held" } : { text: split ? "2 states" : `serial ${shown}`, tone: "plain" },
    real: { text: drifted ? `${drifted} changed` : free ? `${free} not in state` : "", tone: drifted ? "held" : "plain" },
  };
}
