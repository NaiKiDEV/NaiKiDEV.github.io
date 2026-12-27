import { stripComments } from "../../shaders/program.ts";
import { closing, splitTop, workgroupSize, workgroupVars, type SharedVar } from "./workgroup.ts";

export { constants, evaluate, workgroupSize } from "./workgroup.ts";

export interface Plan {
  readonly code: string;
  readonly vars: readonly SharedVar[];
  readonly skipped: readonly string[];
  readonly total: number;
  readonly sites: number;
  readonly notes: string | null;
  readonly writers: number;
  readonly size: readonly [number, number, number] | null;
}

export const MAX_STEPS = 24;
export const HEADER = 8;
export const MARKS = 2;
export const EVENTS = 3;
export const ALL_GROUPS = 1;
export const RECORD_EVENTS = 2;

const BUILTINS = {
  global_invocation_id: "vec3u",
  local_invocation_id: "vec3u",
  workgroup_id: "vec3u",
  local_invocation_index: "u32",
  num_workgroups: "vec3u",
} as const;

type Builtin = keyof typeof BUILTINS;

function access(v: SharedVar, index: string): string {
  let out = v.name;
  for (let k = 0; k < v.dims.length; k++) {
    const inner = v.dims.slice(k + 1).reduce((a, b) => a * b, 1);
    const part = inner === 1 ? index : `(${index} / ${inner}u)`;
    out += k === 0 && inner !== 1 ? `[${part}]` : `[${part} % ${v.dims[k]}u]`;
  }
  return v.atomic ? `atomicLoad(&${out})` : out;
}

function encode(v: SharedVar, value: string): string {
  if (v.width === 1) return `vec4u(bitcast<u32>(${value}), 0u, 0u, 0u)`;
  if (v.width === 2) return `vec4u(bitcast<vec2u>(${value}), 0u, 0u)`;
  if (v.width === 3) return `vec4u(bitcast<vec3u>(${value}), 0u)`;
  return `bitcast<vec4u>(${value})`;
}

function counterUpdate(body: string, vars: readonly SharedVar[]): { at: number; length: number; text: string; name: string } | null {
  for (const v of vars) {
    if (v.dims.length || v.width !== 1 || v.scalar === "f32") continue;
    const re = v.atomic ? new RegExp(`(?<=[;{}]\\s*)atomicAdd\\s*\\(\\s*&\\s*${v.name}\\s*,\\s*1[iu]?\\s*\\)\\s*;`) : new RegExp(`\\b${v.name}\\s*(?:=\\s*${v.name}\\s*\\+|\\+=)\\s*1[iu]?\\s*;`);
    const m = re.exec(body);
    if (!m) continue;
    const text = v.atomic ? `shd_note(u32(atomicAdd(&${v.name}, 1)), shd_at);` : `{ let shd_old = ${v.name}; ${v.name} = shd_old + 1; shd_note(u32(shd_old), shd_at); }`;
    return { at: m.index, length: m[0].length, text, name: v.name };
  }
  return null;
}

function arrayWrite(body: string, vars: readonly SharedVar[], index: string): { at: number; text: string; count: number } | null {
  const v = vars[0];
  if (!v?.dims.length) return null;
  const m = new RegExp(`(?<=[;{}]\\s*)${v.name}((?:\\s*\\[[^\\[\\]]+\\]){${v.dims.length}})\\s*=[^=;][^;]*;`).exec(body);
  const barrier = body.search(/\bworkgroupBarrier\b/);
  if (!m || barrier < m.index) return null;
  const parts = [...m[1]!.matchAll(/\[([^\[\]]+)\]/g)].map((p, k) => `u32(${p[1]}) * ${v.dims.slice(k + 1).reduce((a, b) => a * b, 1)}u`);
  return { at: m.index + m[0].length, text: ` if (shd_events) { shd_wrote(${parts.join(" + ")}, ${index}); }`, count: v.length };
}

export function instrument(code: string): Plan | null {
  const clean = stripComments(code);
  const m = /@compute\b[\s\S]*?\bfn\s+([A-Za-z_]\w*)\s*\(/.exec(clean);
  if (!m) return null;
  const open = m.index + m[0].length - 1;
  const close = closing(clean, open, "(", ")");
  if (close < 0) return null;
  const bodyOpen = clean.indexOf("{", close);
  const bodyClose = bodyOpen < 0 ? -1 : closing(clean, bodyOpen, "{", "}");
  if (bodyClose < 0) return null;

  const names = new Map<Builtin, string>();
  const params = splitTop(clean.slice(open + 1, close));
  for (const p of params) {
    const pm = /^((?:@[A-Za-z_]\w*\s*(?:\([^)]*\))?\s*)*)([A-Za-z_]\w*)\s*:\s*([\s\S]+)$/.exec(p);
    if (!pm) return null;
    const b = /@builtin\s*\(\s*([A-Za-z_]\w*)\s*\)/.exec(pm[1]!);
    if (b) {
      if (b[1]! in BUILTINS) names.set(b[1] as Builtin, pm[2]!);
      continue;
    }
    const struct = new RegExp(`\\bstruct\\s+${pm[3]!.trim()}\\s*\\{`).exec(clean);
    if (!struct) return null;
    const sOpen = struct.index + struct[0].length - 1;
    const sClose = closing(clean, sOpen, "{", "}");
    for (const member of splitTop(clean.slice(sOpen + 1, sClose))) {
      const mm = /@builtin\s*\(\s*([A-Za-z_]\w*)\s*\)\s*([A-Za-z_]\w*)\s*:/.exec(member);
      if (mm && mm[1]! in BUILTINS) names.set(mm[1] as Builtin, `${pm[2]}.${mm[2]}`);
    }
  }
  const added: string[] = [];
  for (const key of Object.keys(BUILTINS) as Builtin[]) {
    if (names.has(key)) continue;
    names.set(key, `shd_${key}`);
    added.push(`@builtin(${key}) shd_${key}: ${BUILTINS[key]}`);
  }
  const gid = names.get("global_invocation_id")!;
  const lid = names.get("local_invocation_id")!;
  const wid = names.get("workgroup_id")!;
  const lix = names.get("local_invocation_index")!;
  const nwg = names.get("num_workgroups")!;

  const { vars, skipped } = workgroupVars(code);
  const total = vars.reduce((a, v) => a + v.count, 0);

  const sites: { from: number; at: number; line: number }[] = [];
  const body = clean.slice(bodyOpen, bodyClose);
  for (const b of body.matchAll(/\bworkgroupBarrier\s*\(\s*\)\s*;/g)) {
    const from = bodyOpen + b.index;
    const at = from + b[0].length;
    sites.push({ from, at, line: (clean.slice(0, at).match(/\n/g)?.length ?? 0) + 1 });
  }
  const update = counterUpdate(body, vars);
  const write = arrayWrite(body, vars, lix);
  const size = workgroupSize(code);
  const span = size ? size[0] * size[1] * size[2] : 0;
  const snap = vars.length > 0 && sites.length > 0;

  const head = [
    snap ? "\n  var shd_step = 0u;" : "",
    `\n  let shd_group = ${wid}.x + ${nwg}.x * (${wid}.y + ${nwg}.y * ${wid}.z);`,
    `\n  let shd_events = (shd_sel.wg.w & ${RECORD_EVENTS}u) != 0u && all(${wid} == shd_sel.wg.xyz);`,
    update ? `\n  let shd_at = shd_group * ${span}u + ${lix};` : "",
    `\n  if (${lix} == 0u) { shd_rank[shd_group] = atomicAdd(&shd_marks[0], 1u) + 1u; }`,
    `\n  if (shd_events) { shd_mark(${lix}, 0u); }`,
    `\n  if (all(${gid} == shd_sel.gid.xyz)) {`,
    `\n    shd_out[0] = vec4u(${gid}, 1u);`,
    `\n    shd_out[1] = vec4u(${lid}, ${lix});`,
    `\n    shd_out[2] = vec4u(${wid}, 0u);`,
    `\n    shd_out[3] = vec4u(${nwg}, 0u);`,
    "\n  }",
  ].join("");

  const inserts: { at: number; skip?: number; text: string }[] = [{ at: bodyOpen + 1, text: head }];
  if (update) inserts.push({ at: bodyOpen + update.at, skip: update.length, text: update.text });
  if (write) inserts.push({ at: bodyOpen + write.at, text: write.text });
  if (snap) {
    for (const s of sites) {
      inserts.push({ at: s.from, text: `if (shd_events && shd_step == 0u) { shd_mark(${lix}, 1u); } ` });
      inserts.push({ at: s.at, text: ` if (shd_events && shd_step == 0u) { shd_mark(${lix}, 2u); } shd_take(shd_step, ${s.line}u, ${wid}, shd_group, ${lix}); workgroupBarrier(); shd_step += 1u;` });
    }
  }
  const kept = params.join(", ");
  const paramText = [kept, ...added].filter((s) => s.length > 0).join(", ");
  let out = clean.slice(0, open + 1) + paramText + clean.slice(close, bodyOpen);
  let cursor = bodyOpen;
  for (const ins of inserts.sort((a, b) => a.at - b.at)) {
    out += clean.slice(cursor, ins.at) + ins.text;
    cursor = ins.at + (ins.skip ?? 0);
  }
  out += clean.slice(cursor);

  const copies = vars.map((v) => {
    if (v.dims.length === 0) return `  shd_out[base + ${v.offset}u] = ${encode(v, access(v, "0u"))};`;
    return `  for (var i = 0u; i < ${v.count}u; i++) {\n    shd_out[base + ${v.offset}u + i] = ${encode(v, access(v, "i"))};\n  }`;
  });
  out += `

struct ShdSelect {
  gid: vec4u,
  wg: vec4u,
}

@group(3) @binding(0) var<uniform> shd_sel: ShdSelect;
@group(3) @binding(1) var<storage, read_write> shd_out: array<vec4u>;
@group(3) @binding(2) var<storage, read_write> shd_rank: array<u32>;
@group(3) @binding(3) var<storage, read_write> shd_marks: array<atomic<u32>>;

fn shd_mark(lix: u32, event: u32) {
  let order = atomicAdd(&shd_marks[1], 1u) + 1u;
  atomicStore(&shd_marks[${MARKS}u + lix * ${EVENTS}u + event], order);
}
`;
  const after = MARKS + span * EVENTS;
  if (write) {
    out += `
fn shd_wrote(slot: u32, lix: u32) {
  if (slot < ${write.count}u) { atomicStore(&shd_marks[${after}u + slot], lix + 1u); }
}
`;
  }
  if (update) {
    out += `
fn shd_note(old: u32, at: u32) {
  atomicStore(&shd_marks[${after + (write?.count ?? 0)}u + at], old + 1u);
}
`;
  }
  if (snap) {
    out += `
fn shd_copy(base: u32) {
${copies.join("\n")}
}

fn shd_take(step: u32, line: u32, wid: vec3u, group: u32, lix: u32) {
  let whole = (shd_sel.wg.w & ${ALL_GROUPS}u) != 0u;
  if (lix == 0u && (whole || all(wid == shd_sel.wg.xyz)) && step < ${MAX_STEPS}u) {
    let first = ${HEADER}u + select(0u, group, whole) * ${groupStride(total)}u;
    shd_out[first + step] = vec4u(line, step + 1u, 0u, 0u);
    shd_copy(first + ${MAX_STEPS}u + step * ${total}u);
  }
}
`;
  }
  return { code: out, vars, skipped, total: snap ? total : 0, sites: snap ? sites.length : 0, notes: update?.name ?? null, writers: write?.count ?? 0, size };
}

export function groupStride(total: number): number {
  return MAX_STEPS * (1 + total);
}
