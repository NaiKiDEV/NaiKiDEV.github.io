export interface Edit {
  readonly kind: "same" | "add" | "del";
  readonly a: number;
  readonly b: number;
}

const LIMIT = 360_000;

export function diffLines(a: readonly string[], b: readonly string[]): Edit[] {
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const n = a.length - head - tail;
  const m = b.length - head - tail;
  const out: Edit[] = [];
  for (let i = 0; i < head; i++) out.push({ kind: "same", a: i, b: i });
  if (n * m > LIMIT) {
    for (let i = 0; i < n; i++) out.push({ kind: "del", a: head + i, b: -1 });
    for (let j = 0; j < m; j++) out.push({ kind: "add", a: -1, b: head + j });
  } else {
    const w = m + 1;
    const table = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        table[i * w + j] = a[head + i] === b[head + j] ? (table[(i + 1) * w + j + 1] as number) + 1 : Math.max(table[(i + 1) * w + j] as number, table[i * w + j + 1] as number);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && a[head + i] === b[head + j]) out.push({ kind: "same", a: head + i++, b: head + j++ });
      else if (i < n && (j >= m || (table[(i + 1) * w + j] as number) >= (table[i * w + j + 1] as number))) out.push({ kind: "del", a: head + i++, b: -1 });
      else out.push({ kind: "add", a: -1, b: head + j++ });
    }
  }
  for (let i = 0; i < tail; i++) out.push({ kind: "same", a: a.length - tail + i, b: b.length - tail + i });
  return out;
}

export function hunks(edits: readonly Edit[], context: number): Edit[][] {
  const shown = new Set<number>();
  edits.forEach((e, i) => {
    if (e.kind !== "same") for (let k = i - context; k <= i + context; k++) shown.add(k);
  });
  const out: Edit[][] = [];
  edits.forEach((e, i) => {
    if (!shown.has(i)) return;
    if (!shown.has(i - 1) || out.length === 0) out.push([]);
    out[out.length - 1]?.push(e);
  });
  return out;
}
