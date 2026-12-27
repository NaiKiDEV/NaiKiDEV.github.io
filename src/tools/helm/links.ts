import type { Sheet } from "./origins.ts";

export type Target =
  | { readonly kind: "path"; readonly path: string }
  | { readonly kind: "helper"; readonly name: string }
  | { readonly kind: "tpl"; readonly line: number }
  | { readonly kind: "out"; readonly line: number }
  | { readonly kind: "revision"; readonly number: number };

export interface Light {
  readonly paths: ReadonlySet<string>;
  readonly helpers: ReadonlySet<string>;
  readonly tpl: ReadonlySet<number>;
  readonly out: ReadonlySet<number>;
  readonly helperLines: ReadonlySet<number>;
}

export function within(path: string, of: string): boolean {
  return path === of || path.startsWith(`${of}.`) || path.startsWith(`${of}[`);
}

export function linked(sheet: Sheet, target: Target): Light {
  const paths = new Set<string>();
  const helpers = new Set<string>();
  const tpl = new Set<number>();
  const out = new Set<number>();
  const helperLines = new Set<number>();
  const lineOf = (i: number): void => {
    const l = sheet.lines[i];
    if (l?.helperLine) helperLines.add(l.helperLine);
  };
  if (target.kind === "path") {
    paths.add(target.path);
    for (const e of sheet.entries) if (e.path && (within(e.path, target.path) || within(target.path, e.path))) for (const l of e.lines) tpl.add(l);
    sheet.lines.forEach((l, i) => {
      if (!l.pieces.some((p) => p.path && within(p.path, target.path))) return;
      out.add(i);
      lineOf(i);
    });
  } else if (target.kind === "helper") {
    helpers.add(target.name);
    for (const e of sheet.entries) if (e.id === `helper:${target.name}`) for (const l of e.lines) tpl.add(l);
    sheet.lines.forEach((l, i) => {
      if (l.helper !== target.name && !l.pieces.some((p) => p.helper === target.name)) return;
      out.add(i);
      lineOf(i);
    });
  } else if (target.kind === "tpl") {
    tpl.add(target.line);
    for (const h of sheet.template[target.line - 1]?.holes ?? []) {
      for (const p of h.paths) paths.add(p);
      for (const n of h.helpers) helpers.add(n);
    }
    sheet.lines.forEach((l, i) => {
      if (l.tpl !== target.line) return;
      out.add(i);
      lineOf(i);
    });
  } else if (target.kind === "out") {
    const l = sheet.lines[target.line];
    out.add(target.line);
    if (l?.tpl) tpl.add(l.tpl);
    for (const p of l?.pieces ?? []) {
      if (p.path) paths.add(p.path);
      if (p.helper) helpers.add(p.helper);
    }
    lineOf(target.line);
  }
  return { paths, helpers, tpl, out, helperLines };
}
