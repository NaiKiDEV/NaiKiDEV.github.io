import type { BoardView } from "./board-view.ts";
import type { Cell } from "./board.ts";
import type { Target } from "./links.ts";
import type { Result } from "./model.ts";
import type { Snapshot } from "./state.ts";

export function summary(r: Result): string {
  const lines = r.error.replace(/^Error: /, "").split("\n").filter((l) => l.trim());
  const last = (lines[lines.length - 1] ?? "").trim();
  if (r.stage === "yaml" && r.error.includes("yaml: ")) return `invalid YAML, ${r.error.slice(r.error.indexOf("yaml: ") + 6)}`;
  const m = /^(?:execution|parse) error at \([^)]*\): (.*)$/.exec(last) ?? /> ?: (?:error calling \w+: )?(.*)$/.exec(last);
  return m ? (m[1] ?? last) : last;
}

export function releaseText(r: Result): string {
  if (!r.release) return "none";
  const { name, namespace, revision, mode } = r.release;
  return mode === "template" ? `${name} in ${namespace}, not stored` : `${name} in ${namespace}, revision ${revision}, ${mode}`;
}

export function resultText(r: Result): string {
  if (r.error) return summary(r);
  return r.kinds.length ? r.kinds.join(", ") : "no manifests";
}

function places(lines: readonly number[]): string {
  return lines.length ? `deployment.yaml, ${lines.length === 1 ? "line" : "lines"} ${lines.join(", ")}` : "";
}

function readAt(snapshot: Snapshot, path: string): string {
  return places(snapshot.sheet.entries.find((x) => x.path === path)?.lines ?? []);
}

export function tipFor(target: Target, snapshot: Snapshot, board: BoardView, cell: Cell | null): string[] {
  return linesFor(target, snapshot, board, cell).filter(Boolean);
}

function linesFor(target: Target, snapshot: Snapshot, board: BoardView, cell: Cell | null): string[] {
  const { sheet } = snapshot;
  if (target.kind === "path") {
    const path = target.path.replace(/^Values\./, "");
    const row = snapshot.board.rows.find((r) => r.path === path);
    if (!row) return [target.path, sheet.entries.find((e) => e.path === target.path)?.text ?? "", readAt(snapshot, target.path)];
    if (row.kind === "map" && !cell) return [readAt(snapshot, `Values.${path}`)];
    return [board.sentence(row), cell?.detail ?? "", readAt(snapshot, `Values.${path}`)];
  }
  if (target.kind === "helper") return [target.name, places(sheet.entries.find((e) => e.id === `helper:${target.name}`)?.lines ?? [])];
  if (target.kind === "tpl") {
    const l = sheet.template[target.line - 1];
    const state = l?.state === "skipped" ? "not rendered, the condition is false" : l?.state === "unreached" ? "not reached" : "";
    return [`${target.line}  ${l?.text.trim() ?? ""}`, state];
  }
  if (target.kind === "out") {
    const l = sheet.lines[target.line];
    if (!l) return [];
    const source = sheet.template[l.tpl - 1]?.text.trim() ?? "";
    const from = !l.tpl ? "" : source === l.text.trim() ? places([l.tpl]) : `${l.tpl}  ${source}`;
    const values = [...new Set(l.pieces.filter((p) => p.path).map((p) => p.path))].map((p) => {
      const row = snapshot.board.rows.find((r) => `Values.${r.path}` === p);
      return row ? board.sentence(row) : p;
    });
    return [l.text.trim(), from, l.helper ? `${l.helper}, _helpers.tpl line ${l.helperLine}` : "", ...values];
  }
  return [];
}
