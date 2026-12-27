import type { Result } from "./model.ts";
import { atOrBefore, breakLines, lineStarts, withoutNoValue, type Piece } from "./origin-lines.ts";
import { toner, type Tone } from "./tones.ts";
import type { Gate, Part, Read, Span } from "./trace.ts";
import { goPrint, isMap, type V } from "./yaml.ts";

export interface OutLine {
  readonly text: string;
  readonly tpl: number;
  readonly span: number;
  readonly helper: string;
  readonly helperLine: number;
  readonly pieces: readonly Piece[];
  readonly own: number;
  readonly pad: number;
}

export interface Hole {
  readonly from: number;
  readonly to: number;
  readonly paths: readonly string[];
  readonly helpers: readonly string[];
}

export interface TplLine {
  readonly text: string;
  readonly holes: readonly Hole[];
  readonly state: "run" | "skipped" | "unreached" | "stopped";
  readonly eaten: readonly (readonly [number, number])[];
  readonly joined: boolean;
}

export interface Bracket {
  readonly from: number;
  readonly to: number;
  readonly off: boolean;
}

export interface Entry {
  readonly id: string;
  readonly path: string;
  readonly label: string;
  readonly text: string;
  readonly tone: Tone;
  readonly lines: readonly number[];
  readonly missing: boolean;
  readonly failed: boolean;
}

export interface Sheet {
  readonly lines: readonly OutLine[];
  readonly template: readonly TplLine[];
  readonly brackets: readonly Bracket[];
  readonly entries: readonly Entry[];
  readonly stop: number;
  readonly problem: number;
  readonly returned: boolean;
}

function grouped<T extends { readonly pos: number }>(items: readonly T[], opens: readonly number[]): Map<number, T[]> {
  const out = new Map<number, T[]>();
  for (const item of items) {
    const at = atOrBefore(opens, item.pos);
    const list = out.get(at);
    if (list) list.push(item);
    else out.set(at, [item]);
  }
  return out;
}

function measure(parts: readonly Part[], sizes: Map<string, string>): void {
  for (const p of parts) {
    if (p.kind !== "include") continue;
    sizes.set(p.name, p.text.includes("\n") ? `${p.text.split("\n").length} lines` : p.text);
    for (const s of p.spans) measure(s.parts, sizes);
  }
}

function helpersOf(span: Span): string[] {
  const out: string[] = [];
  const walk = (parts: readonly Part[]): void => {
    for (const p of parts) {
      if (p.kind !== "include") continue;
      if (!out.includes(p.name)) out.push(p.name);
      for (const s of p.spans) walk(s.parts);
    }
  };
  walk(span.parts);
  return out;
}

function shortValue(v: V | undefined, missing: boolean): string {
  if (missing || v === undefined || v === null) return "missing";
  if (Array.isArray(v)) return v.length ? `${v.length} ${v.length === 1 ? "item" : "items"}` : "[]";
  if (isMap(v)) return v.size ? `${v.size} ${v.size === 1 ? "key" : "keys"}` : "{}";
  return v === "" ? '""' : goPrint(v);
}

export function sheetOf(result: Result): Sheet {
  const source = result.files["deployment.yaml"] ?? "";
  const { trace } = result;
  const tone = toner(result);
  const stop = result.stop?.file === "deployment.yaml" ? Math.min(result.stop.line, source.trimEnd().split("\n").length) : 0;
  const lines: OutLine[] = [];
  const failedAtAll = trace !== null && trace.failed !== null;

  if (trace) {
    const raw = breakLines(trace.text, trace.frame.spans, source, tone).map(withoutNoValue);
    const total = failedAtAll ? Infinity : result.manifest.replace(/\n$/, "").split("\n").length;
    const plain = (text: string): OutLine => ({ text, tpl: 0, span: -1, helper: "", helperLine: 0, pieces: [], own: 0, pad: 0 });
    for (const b of result.blocks) {
      if (!failedAtAll) lines.push(plain("---"), plain("# Source: api/templates/deployment.yaml"));
      raw.slice(b.line, b.line + b.count).forEach((r, i) => {
        const cut = i === 0 ? b.trim : 0;
        const end = i === b.count - 1 && b.count > 1 ? Math.min(b.tail, r.text.length) : r.text.length;
        const move = (x: number): number => Math.max(0, Math.min(x, end) - cut);
        lines.push({
          text: r.text.slice(cut, end),
          tpl: r.line,
          span: r.span,
          helper: r.helper,
          helperLine: r.helperLine,
          pieces: cut || end < r.text.length ? r.pieces.map((p) => ({ ...p, from: move(p.from), to: move(p.to) })) : r.pieces,
          own: move(r.own),
          pad: r.pad,
        });
      });
    }
    if (lines.length > total) lines.length = total;
  }

  const text = source.split("\n");
  if (text[text.length - 1] === "") text.pop();
  const starts = lineStarts(source);
  const lineOf = (pos: number): number => atOrBefore(starts, pos) + 1;
  const state: TplLine["state"][] = text.map((_, i) => (!trace || (stop && i + 1 > stop) ? "unreached" : i + 1 === stop ? "stopped" : "run"));
  if (!trace && stop) state[stop - 1] = "stopped";
  const brackets: Bracket[] = [];
  for (const g of trace?.frame.gates ?? []) {
    const from = lineOf(g.pos);
    const middle = g.middle < 0 ? 0 : lineOf(g.middle);
    const to = lineOf(g.end);
    const hide = (a: number, b: number): void => {
      for (let i = a + 1; i < b; i++) state[i - 1] = "skipped";
      if (b > a + 1) brackets.push({ from: a, to: b, off: true });
    };
    if (g.runs) {
      brackets.push({ from, to: middle || to, off: false });
      if (middle) hide(middle, to);
    } else {
      hide(from, middle || to);
      if (g.other) brackets.push({ from: middle, to, off: false });
    }
  }

  const eaten: [number, number][][] = text.map(() => []);
  const joined = text.map(() => false);
  const eat = (from: number, to: number): void => {
    for (let i = from; i < to; i++) {
      const line = lineOf(i) - 1;
      const col = i - (starts[line] ?? 0);
      if (source[i] === "\n") joined[line] = true;
      else {
        const list = eaten[line] ?? [];
        const last = list[list.length - 1];
        if (last && last[1] === col) last[1] = col + 1;
        else list.push([col, col + 1]);
      }
    }
  };
  const holes: Hole[][] = text.map(() => []);
  const entries = new Map<string, { path: string; label: string; text: string; tone: Tone; lines: number[]; missing: boolean; failed: boolean }>();
  const enter = (id: string, line: number, make: () => { label: string; text: string; tone: Tone; missing: boolean }, failed: boolean): void => {
    const known = entries.get(id);
    if (known) {
      if (!known.lines.includes(line)) known.lines.push(line);
      if (failed) known.failed = true;
    } else entries.set(id, { path: id.startsWith("helper:") ? "" : id, ...make(), lines: [line], failed });
  };
  let taken = false;
  const actions = [...source.matchAll(/\{\{[\s\S]*?\}\}/g)];
  const opens = actions.map((m) => m.index);
  const spansIn = grouped<Span>(trace?.frame.spans.filter((s) => s.kind === "action") ?? [], opens);
  const gatesIn = grouped<Gate>(trace?.frame.gates ?? [], opens);
  for (const [i, m] of actions.entries()) {
    const from = m.index;
    const to = from + m[0].length;
    if (/^\{\{-\s/.test(m[0])) {
      let k = from;
      while (k > 0 && /\s/.test(source[k - 1] as string)) k--;
      eat(k, from);
    }
    if (/\s-\}\}$/.test(m[0])) {
      let k = to;
      while (k < source.length && /\s/.test(source[k] as string)) k++;
      eat(to, k);
    }
    const reads: Read[] = [];
    const helpers: string[] = [];
    const sizes = new Map<string, string>();
    const line = lineOf(from);
    let ran = false;
    for (const s of spansIn.get(i) ?? []) {
      if (s.pos >= to) continue;
      ran = true;
      for (const r of s.reads) if (!reads.some((x) => x.path === r.path)) reads.push(r);
      for (const h of helpersOf(s)) if (!helpers.includes(h)) helpers.push(h);
      measure(s.parts, sizes);
    }
    for (const g of gatesIn.get(i) ?? []) {
      if (g.pos >= to) continue;
      ran = true;
      for (const r of g.reads) if (!reads.some((x) => x.path === r.path)) reads.push(r);
    }
    const failing = stop > 0 && line === stop && !ran && !taken && trace?.failed;
    if (failing) {
      taken = true;
      reads.push(...failing.reads);
      helpers.push(...failing.names);
    }
    const last = failing ? failing.reads[failing.reads.length - 1]?.path : undefined;
    for (const r of reads) {
      enter(r.path, line, () => ({ label: r.path.replace(/^Values\./, ""), text: shortValue(r.value, r.missing), tone: tone(r.path), missing: r.missing }), r.path === last);
    }
    for (const h of helpers) enter(`helper:${h}`, line, () => ({ label: h, text: sizes.get(h) ?? "", tone: "helper", missing: false }), false);
    const lastLine = lineOf(to - 1);
    for (let l = line; l <= lastLine; l++) {
      const begin = starts[l - 1] ?? 0;
      holes[l - 1]?.push({ from: Math.max(0, from - begin), to: Math.min((text[l - 1] ?? "").length, to - begin), paths: reads.map((r) => r.path), helpers });
    }
  }

  return {
    lines,
    template: text.map((t, i) => ({ text: t, holes: holes[i] ?? [], state: state[i] ?? "run", eaten: eaten[i] ?? [], joined: joined[i] ?? false })),
    brackets,
    entries: [...entries].map(([id, e]) => ({ id, ...e })),
    stop,
    problem: result.problem,
    returned: result.manifest !== "",
  };
}
