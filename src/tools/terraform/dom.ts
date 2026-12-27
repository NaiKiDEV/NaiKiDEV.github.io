export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function button(cls: string, text: string, on: () => void): HTMLButtonElement {
  const node = el("button", cls, text);
  node.type = "button";
  node.addEventListener("click", on);
  return node;
}
