import type { Row } from "./compare.ts";
import type { AttrChange, Change, OutputChange, Plan } from "./model.ts";
import { RESOURCES, Unknown, hasUnknown, isMap, type Value } from "./provider.ts";
import type { Scene } from "./scene.ts";
import { showing, type Film, type Job } from "./timeline.ts";

type LineTone = "plain" | "dim" | "create" | "change" | "destroy" | "forces" | "read" | "unknown" | "drift" | "error";

export interface Line {
  readonly text: string;
  readonly tone: LineTone;
  readonly full?: string;
}

const LONG = 44;

export function fmt(v: Value | undefined, sensitive = false): string {
  if (sensitive && v !== null && v !== undefined && !(v instanceof Unknown)) return "(sensitive value)";
  if (v === undefined || v === null) return "null";
  if (v instanceof Unknown) return "(known after apply)";
  if (typeof v === "string") return JSON.stringify(v);
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return `[${v.map((x) => fmt(x)).join(", ")}]`;
  if (isMap(v)) {
    const entries = Object.entries(v);
    return entries.length ? `{ ${entries.map(([k, x]) => `${k} = ${fmt(x)}`).join(", ")} }` : "{}";
  }
  return String(v);
}

export function short(text: string, most = LONG): string {
  if (text.length <= most) return text;
  const tail = Math.floor(most * 0.35);
  return `${text.slice(0, most - 3 - tail)}...${text.slice(text.length - tail)}`;
}

function attrText(a: AttrChange, width: number, cut: (t: string) => string): string {
  const name = a.name.padEnd(width);
  if (a.op === "+") return `+ ${name} = ${cut(fmt(a.after, a.sensitive))}`;
  if (a.op === "-") return `- ${name} = ${cut(fmt(a.before, a.sensitive))} -> null`;
  return `~ ${name} = ${cut(fmt(a.before, a.sensitive))} -> ${cut(fmt(a.after, a.sensitive))}${a.forces ? " # forces replacement" : ""}`;
}

function rank(a: AttrChange, type: string): number {
  if (a.forces) return 0;
  if (!hasUnknown(a.after)) return 1;
  return RESOURCES[type]?.computed.includes(a.name) ? 3 : 2;
}

function attrLines(attrs: readonly AttrChange[], type: string, tone: (a: AttrChange) => LineTone): Line[] {
  const width = Math.min(24, Math.max(0, ...attrs.map((a) => a.name.length)));
  return [...attrs]
    .sort((a, b) => rank(a, type) - rank(b, type))
    .map((a) => ({ text: attrText(a, width, short), full: attrText(a, 0, (t) => t), tone: tone(a) }));
}

function header(c: Change): string {
  if (c.mode === "data") return `# ${c.address} will be read during apply`;
  switch (c.action) {
    case "create":
      return `# ${c.address} will be created`;
    case "update":
      return `# ${c.address} will be updated in-place`;
    case "replace":
      return `# ${c.address} must be replaced`;
    case "delete":
      return `# ${c.address} will be destroyed`;
    case "forget":
      return `# ${c.address} will no longer be managed by Terraform, but will not be destroyed`;
    default:
      return c.importing ? `# ${c.address} will be imported` : c.previous ? `# ${c.previous} has moved to ${c.address}` : `# ${c.address}, no changes`;
  }
}

function outputLine(o: OutputChange): Line {
  if (o.op === "+") return { text: `+ ${o.name} = ${short(fmt(o.after))}`, tone: "create" };
  if (o.op === "-") return { text: `- ${o.name} = ${short(fmt(o.before))} -> null`, tone: "destroy" };
  return { text: `~ ${o.name} = ${short(fmt(o.before))} -> ${short(fmt(o.after))}`, tone: "change" };
}

function changeTone(c: Change, a: AttrChange): LineTone {
  if (a.forces) return "forces";
  if (hasUnknown(a.after)) return "unknown";
  return a.op === "+" ? "create" : a.op === "-" ? "destroy" : c.action === "create" ? "create" : "change";
}

function kept(row: Row): Line[] {
  const attrs = Object.entries(row.values.state ?? row.values.real ?? {}).filter(([, v]) => v !== null);
  const width = Math.min(24, Math.max(0, ...attrs.map(([k]) => k.length)));
  const secret = RESOURCES[row.type]?.sensitive ?? [];
  const hidden = attrs.filter(([k]) => secret.includes(k)).map(([k, v]) => ({ text: `  ${k.padEnd(width)} = ${fmt(v, true)} in the plan, ${short(fmt(v))} in state`, tone: "plain" as const }));
  return [...hidden, ...attrs.filter(([k]) => !secret.includes(k)).map(([k, v]) => ({ text: `  ${k.padEnd(width)} = ${short(fmt(v), 72)}`, tone: "dim" as const }))];
}

export function planLines(row: Row | null, plan: Plan): Line[] {
  const out: Line[] = [];
  for (const e of plan.errors) {
    out.push({ text: `Error: ${e.summary}${e.line ? `, main.tf line ${e.line}` : ""}`, tone: "error" });
    if (e.detail) out.push({ text: e.detail, tone: "plain" });
  }
  if (!row) return out;
  const name = row.address || row.object;
  if (row.lost) out.push({ text: `# ${name} was deleted outside Terraform`, tone: "drift" });
  if (row.drift.length) {
    out.push({ text: `# ${name} was changed outside Terraform`, tone: "drift" });
    out.push(...attrLines(row.drift, row.type, () => "drift"));
    if (row.change?.action === "noop") out.push({ text: "# no action, ignore_changes lists what changed", tone: "dim" });
  }
  const c = row.change;
  if (c && !(c.action === "noop" && row.drift.length)) {
    out.push({ text: header(c), tone: "plain" });
    if (c.reason) out.push({ text: `# ${c.reason}`, tone: "dim" });
    if (c.previous && c.action !== "noop") out.push({ text: `# (moved from ${c.previous})`, tone: "dim" });
    if (c.importing && c.action !== "noop") out.push({ text: `# (imported from "${c.importing}")`, tone: "dim" });
    out.push(...attrLines(c.attrs, c.type, (a) => changeTone(c, a)));
    if (c.hidden > 0) out.push({ text: `# (${c.hidden} unchanged ${c.hidden === 1 ? "attribute" : "attributes"} hidden)`, tone: "dim" });
    if (c.action === "noop") return [...out.slice(0, -1), ...kept(row)];
  } else if (!c && !plan.errors.length) {
    if (row.mode === "data") out.push({ text: `# ${name} was read during the plan`, tone: "plain" });
    else if (!row.address) out.push({ text: `# ${name} exists in the account and isn't in state`, tone: "plain" });
  }
  if (plan.outputs.length && !plan.errors.length) {
    out.push({ text: "Changes to Outputs:", tone: "dim" });
    out.push(...plan.outputs.map(outputLine));
  }
  return out;
}

export function summary(p: Plan): string {
  if (p.errors.length) return `Error: ${p.errors[0]?.summary ?? ""}`;
  if (!p.steps.length && !p.moves.length && !p.outputs.length) return "No changes";
  const imports = p.imports ? `${p.imports} to import, ` : "";
  const moves = p.moves.length ? `${p.moves.length} moved, ` : "";
  return `Plan: ${imports}${moves}${p.add} to add, ${p.change} to change, ${p.destroy} to destroy`;
}

const DOING: Readonly<Record<Job["kind"], readonly [string, string, LineTone]>> = {
  create: ["Creating...", "Creation complete", "create"],
  replacement: ["Creating...", "Creation complete", "create"],
  update: ["Modifying...", "Modifications complete", "change"],
  destroy: ["Destroying...", "Destruction complete", "destroy"],
  deposed: ["Destroying the old object...", "Destruction complete", "destroy"],
  read: ["Reading...", "Read complete", "read"],
  import: ["Importing...", "Import complete", "read"],
  forget: ["Removing from state...", "Removed from state", "dim"],
  move: ["Moving in state...", "Moved in state", "dim"],
};

export function logLines(before: Scene, film: Film, t: number): Line[] {
  const two = film.jobs.some((j) => j.run > 0);
  return [...film.jobs]
    .sort((a, b) => a.start - b.start)
    .filter((j) => j.start <= t)
    .map((j) => {
      const [doing, done, tone] = DOING[j.kind];
      const ended = t >= j.end;
      const row = before.rows.find((r) => r.key === j.row);
      const gone = j.kind === "destroy" ? "real" : j.kind === "deposed" ? "side" : null;
      const seen = row && ended ? showing(row, gone ?? "state", film.turns, gone ? j.start : j.end).cell : null;
      const id = seen && seen.look !== "slot" ? ` [id=${short(seen.body, 40)}]` : "";
      const what = j.failed && ended ? "Error, already exists" : ended ? `${done}${id}` : doing;
      return { text: `${two ? `run ${j.run + 1}  ` : ""}${j.address}: ${what}`, tone: j.failed && ended ? "error" : ended ? tone : "plain" };
    });
}
