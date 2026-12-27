export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function button(cls: string, text: string): HTMLButtonElement {
  const b = el("button", cls, text);
  b.type = "button";
  return b;
}

export function count(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}

export function num(n: number, digits = 2): string {
  const v = Math.abs(n) < 0.5 * 10 ** -digits ? 0 : n;
  return v.toFixed(digits);
}

export function vec(v: ArrayLike<number>, size: number, digits = 2): string {
  const out: string[] = [];
  for (let i = 0; i < size; i++) out.push(num(v[i] ?? 0, digits));
  return out.join(" ");
}

export function plural(n: number, one: string, many: string): string {
  return `${count(n)} ${n === 1 ? one : many}`;
}
