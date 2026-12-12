import { choiceValues, onChoice } from "../kit/client";
import { applyTokens, resolve } from "../kit/resolve";
import {
  API_SLOTS,
  CONTROLS,
  CURRENT_VERSION,
  LEVEL_LABEL,
  TOKENS,
  api,
  changelog,
  examples,
  levelOf,
  nextVersion,
  overrides,
  release,
  type Release,
} from "./changes";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function setText(node: Element | null, value: string): void {
  if (node && node.textContent !== value) node.textContent = value;
}

const fig = document.querySelector<HTMLElement>('[data-specimen="release"]');

if (fig) {
  const body = fig.querySelector<HTMLElement>("[data-api]");
  const log = fig.querySelector<HTMLElement>("[data-log]");
  const shelf = fig.querySelector<HTMLElement>("[data-examples]");

  const renderApi = (r: Release) => {
    if (!body) return;
    const rows = api(r);
    const out: HTMLTableRowElement[] = [];
    for (let i = 0; i < API_SLOTS; i += 1) {
      const row = rows[i];
      const tr = el("tr");
      if (!row) {
        tr.className = "rl-empty";
        tr.setAttribute("aria-hidden", "true");
        tr.append(el("th"), el("td"), el("td"), el("td"));
      } else {
        const name = el("th", "ds-num", row.name);
        name.scope = "row";
        const status = el("td");
        if (row.deprecated) status.append(el("span", "ds-tag", "Deprecated"));
        tr.append(name, el("td", undefined, row.values), el("td", "ds-num", row.fallback), status);
      }
      out.push(tr);
    }
    body.replaceChildren(...out);
  };

  const renderLog = (r: Release) => {
    if (!log) return;
    const entries = changelog(r);
    if (entries.length === 0) {
      log.replaceChildren(el("li", "ds-muted", `No changes since ${CURRENT_VERSION}.`));
      return;
    }
    log.replaceChildren(
      ...entries.map((e) => {
        const li = el("li");
        li.append(el("span", "rl-cat", e.category), el("span", undefined, e.text));
        return li;
      }),
    );
  };

  const renderExamples = (r: Release) => {
    if (!shelf) return;
    shelf.replaceChildren(
      ...examples(r).map((e) => {
        const b = el("button", "ds-button", e.label);
        b.type = "button";
        b.tabIndex = -1;
        if (e.variant === "secondary") b.dataset.variant = "secondary";
        b.dataset.size = e.size;
        return b;
      }),
    );
  };

  const update = () => {
    const r = release(choiceValues(fig));
    for (const c of CONTROLS) {
      const l = levelOf(c.name, r);
      setText(fig.querySelector(`[data-level="${c.name}"]`), l ? LEVEL_LABEL[l] : "");
    }
    const next = nextVersion(r);
    setText(fig.querySelector("[data-next]"), next ?? "None");
    setText(fig.querySelector("[data-doc-version]"), next ?? CURRENT_VERSION);
    setText(fig.querySelector("[data-log-version]"), next ?? CURRENT_VERSION);
    renderApi(r);
    renderLog(r);
    renderExamples(r);
    applyTokens(fig, resolve(TOKENS, { overrides: overrides(r) }));
  };

  onChoice(fig, update);
}
