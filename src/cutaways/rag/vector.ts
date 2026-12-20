export function dot(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

export function norm(a: ArrayLike<number>): number {
  return Math.sqrt(dot(a, a));
}

export function cosine(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const n = norm(a) * norm(b);
  return n === 0 ? 0 : dot(a, b) / n;
}

export function similarities(query: ArrayLike<number>, vectors: readonly ArrayLike<number>[]): number[] {
  return vectors.map((v) => cosine(query, v));
}

function toBytes(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

export function quantize(vectors: readonly ArrayLike<number>[]): { data: string; scales: number[] } {
  const dims = vectors[0]?.length ?? 0;
  const bytes = new Uint8Array(vectors.length * dims);
  const scales: number[] = [];
  vectors.forEach((v, i) => {
    let max = 0;
    for (let j = 0; j < dims; j++) max = Math.max(max, Math.abs(v[j]));
    const scale = max / 127 || 1;
    scales.push(Number(scale.toPrecision(6)));
    for (let j = 0; j < dims; j++) bytes[i * dims + j] = Math.round(v[j] / scale) & 255;
  });
  return { data: toBase64(bytes), scales };
}

export function dequantize(data: string, scales: readonly number[], dims: number): Float32Array[] {
  const bytes = toBytes(data);
  const signed = new Int8Array(bytes.buffer, bytes.byteOffset, bytes.length);
  return scales.map((scale, i) => {
    const v = new Float32Array(dims);
    for (let j = 0; j < dims; j++) v[j] = signed[i * dims + j] * scale;
    return v;
  });
}

export function packBytes(values: readonly number[], scale: number): string {
  const bytes = new Uint8Array(values.length);
  values.forEach((v, i) => (bytes[i] = Math.max(-128, Math.min(127, Math.round(v / scale))) & 255));
  return toBase64(bytes);
}

export function unpackBytes(data: string, scale: number): Float32Array {
  const bytes = toBytes(data);
  const signed = new Int8Array(bytes.buffer, bytes.byteOffset, bytes.length);
  const out = new Float32Array(signed.length);
  for (let i = 0; i < signed.length; i++) out[i] = signed[i] * scale;
  return out;
}

export function packUnit(values: readonly number[]): string {
  const bytes = new Uint8Array(values.length * 2);
  values.forEach((v, i) => {
    const q = Math.max(0, Math.min(65535, Math.round(v * 65535)));
    bytes[i * 2] = q >> 8;
    bytes[i * 2 + 1] = q & 255;
  });
  return toBase64(bytes);
}

export function unpackUnit(data: string): number[] {
  const bytes = toBytes(data);
  const out: number[] = [];
  for (let i = 0; i + 1 < bytes.length; i += 2) out.push(((bytes[i] << 8) | bytes[i + 1]) / 65535);
  return out;
}
