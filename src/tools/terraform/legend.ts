import { el } from "./dom.ts";

const ITEMS: readonly { readonly name: string; readonly label: string; readonly shape: string }[] = [
  { name: "value", label: "Set", shape: '<rect x="4" y="2" width="4" height="8" fill="currentColor"/>' },
  { name: "none", label: "Not set", shape: '<rect x="5" y="5" width="2" height="2" fill="currentColor"/>' },
  { name: "next", label: "To be written", shape: '<rect x="1.5" y="2" width="4" height="8" fill="currentColor"/>' },
  { name: "past", label: "To be replaced", shape: '<rect x="4.5" y="2.5" width="3.4" height="7" fill="none" stroke="currentColor"/>' },
  { name: "unknown", label: "Known after apply", shape: '<circle cx="6" cy="6" r="3" fill="none" stroke="currentColor" stroke-width="1.3"/>' },
  { name: "drift", label: "Changed outside", shape: '<path d="M6 1.2 9.8 6 6 10.8 2.2 6Z" fill="currentColor"/>' },
  { name: "secret", label: "Secret", shape: '<path d="M6 1.8v8.4M2.4 3.9l7.2 4.2M9.6 3.9 2.4 8.1" stroke="currentColor" stroke-width="1.3" fill="none"/>' },
];

export function legend(): HTMLElement {
  const root = el("div", "tf-legend");
  root.setAttribute("aria-label", "One mark for each attribute");
  for (const item of ITEMS) {
    const key = el("span", `tf-key tf-key-${item.name}`);
    const second = item.name === "next" ? '<rect x="7" y="2" width="4" height="8" class="tf-key-new"/>' : "";
    key.innerHTML = `<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">${item.shape}${second}</svg>`;
    key.append(item.label);
    root.append(key);
  }
  return root;
}
