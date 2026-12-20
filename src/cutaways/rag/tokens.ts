import type { TokenMap } from "./types.ts";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

export function encodeTokens(map: TokenMap): string {
  let out = "";
  let prev = 0;
  for (let i = 0; i < map.starts.length; i++) {
    const v = (map.starts[i] - prev) * 2 + (map.cont[i] ? 1 : 0);
    out += v < ALPHABET.length ? ALPHABET[v] : `_${v.toString(36)}_`;
    prev = map.starts[i];
  }
  return out;
}

export function decodeTokens(code: string, length: number): TokenMap {
  const starts: number[] = [];
  const cont: boolean[] = [];
  let prev = 0;
  for (let i = 0; i < code.length; i++) {
    let v: number;
    if (code[i] === "_") {
      const close = code.indexOf("_", i + 1);
      v = parseInt(code.slice(i + 1, close), 36);
      i = close;
    } else {
      v = ALPHABET.indexOf(code[i]);
    }
    prev += v >> 1;
    starts.push(prev);
    cont.push((v & 1) === 1);
  }
  return { starts, cont, length };
}

function isWordChar(c: string): boolean {
  return /[a-z0-9]/i.test(c);
}

export function alignTokens(text: string, pieces: readonly string[]): TokenMap {
  const lower = text.toLowerCase();
  const starts: number[] = [];
  const cont: boolean[] = [];
  let pos = 0;
  for (const piece of pieces) {
    const continued = piece.startsWith("##") && piece.length > 2;
    if (!continued) while (pos < lower.length && /\s/.test(lower[pos])) pos++;
    starts.push(pos);
    cont.push(pos > 0 && !/\s/.test(lower[pos - 1]));
    if (piece === "[UNK]") {
      if (!isWordChar(lower[pos])) pos++;
      else while (pos < lower.length && isWordChar(lower[pos])) pos++;
      continue;
    }
    const core = continued ? piece.slice(2) : piece;
    if (!lower.startsWith(core, pos)) throw new Error(`Token "${piece}" doesn't match the text at ${pos}: "${text.slice(pos, pos + 20)}"`);
    pos += core.length;
  }
  return { starts, cont, length: text.length };
}

export function lowerBound(map: TokenMap, char: number): number {
  let lo = 0;
  let hi = map.starts.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (map.starts[mid] < char) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function countTokens(map: TokenMap, start: number, end: number): number {
  if (end <= start) return 0;
  return lowerBound(map, end) - lowerBound(map, start);
}

export function charAt(map: TokenMap, token: number): number {
  return token >= map.starts.length ? map.length : map.starts[token];
}
