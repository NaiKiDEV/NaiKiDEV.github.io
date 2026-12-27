import { choiceValues, onChoice } from "../kit/client.ts";
import { onBoxChange } from "../kit/leaders.ts";
import { flash, still } from "../kit/motion.ts";
import { applyTokens, resolve } from "../kit/resolve.ts";
import {
  API_SLOTS,
  CONTROLS,
  CURRENT_VERSION,
  LANES,
  LEVEL_LABEL,
  TOKENS,
  api,
  bump,
  changelog,
  digits,
  examples,
  levelOf,
  nextVersion,
  overrides,
  release,
  type Release,
} from "./changes.ts";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function setText(node: Element | null, value: string): void {
  if (node && node.textContent !== value) node.textContent = value;
}

function mark(node: Element): string {
  const { variant, size } = (node as HTMLElement).dataset;
  return [(node.textContent ?? "").replace(/\s+/g, ""), variant, size].join("|");
}

function swap(host: Element, next: readonly HTMLElement[], show: (el: HTMLElement) => void): void {
  const before = new Set([...host.children].map(mark));
  host.replaceChildren(...next);
  for (const child of next) if (!before.has(mark(child)) && child.textContent) show(child);
}

function appear(node: HTMLElement): void {
  if (!still()) node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: "ease-out" });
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
    swap(body, out, flash);
  };

  const renderLog = (r: Release) => {
    if (!log) return;
    const entries = changelog(r);
    if (entries.length === 0) {
      log.replaceChildren(el("li", "ds-muted", `No changes since ${CURRENT_VERSION}.`));
      return;
    }
    swap(
      log,
      entries.map((e) => {
        const li = el("li");
        li.append(el("span", "rl-cat", e.category), el("span", undefined, e.text));
        return li;
      }),
      flash,
    );
  };

  const renderExamples = (r: Release) => {
    if (!shelf) return;
    swap(
      shelf,
      examples(r).map((e) => {
        const b = el("button", "ds-button", e.label);
        b.type = "button";
        b.tabIndex = -1;
        if (e.variant === "secondary") b.dataset.variant = "secondary";
        b.dataset.size = e.size;
        return b;
      }),
      appear,
    );
  };

  const changes = fig.querySelector<HTMLElement>("[data-changes]");
  const marks = [...fig.querySelectorAll<HTMLElement>("[data-mark]")];
  const tracks = new Map([...fig.querySelectorAll<HTMLElement>("[data-track]")].map((track) => [track.dataset.track, track]));
  const cells = [...fig.querySelectorAll<HTMLElement>("[data-digits] > span")];
  let top = bump(release(choiceValues(fig)));

  const drawLanes = (r: Release) => {
    if (!changes) return;
    const start = changes.getBoundingClientRect().top;
    const rows = marks.map((mark) => {
      const box = mark.getBoundingClientRect();
      return { mark, level: levelOf(mark.dataset.mark as keyof Release, r), y: (box.top + box.bottom) / 2 - start };
    });
    const next = bump(r);
    const digit = digits(r);
    for (const { mark, level } of rows) {
      mark.toggleAttribute("data-on", level !== null);
      mark.toggleAttribute("data-top", level !== null && level === next);
      if (level) mark.style.setProperty("--lane", String(LANES.findIndex((lane) => lane.id === level)));
    }
    for (const { id } of LANES) {
      const track = tracks.get(id);
      const from = rows.find((row) => row.level === id)?.y;
      if (!track) continue;
      track.toggleAttribute("data-top", id === next);
      track.style.setProperty("--from", from === undefined ? "100%" : `${from}px`);
      if (id === next && next !== top && !still()) track.animate([{ "--to": "100%" }, { "--to": "0%" }], { duration: 420, easing: "ease-in-out" });
    }
    cells.forEach((cell, i) => {
      if (cell.textContent !== (digit[i]?.text ?? "")) appear(cell);
      cell.textContent = digit[i]?.text ?? "";
      cell.dataset.role = digit[i]?.role ?? "";
    });
    fig.querySelector("[data-none]")?.toggleAttribute("hidden", next !== null);
    top = next;
  };

  const update = () => {
    const r = release(choiceValues(fig));
    for (const c of CONTROLS) {
      const l = levelOf(c.name, r);
      setText(fig.querySelector(`[data-level="${c.name}"]`), l ? LEVEL_LABEL[l] : "");
    }
    const next = nextVersion(r);
    setText(fig.querySelector("[data-next]"), next ?? "None");
    for (const tag of fig.querySelectorAll<HTMLElement>("[data-doc-version], [data-log-version]")) {
      const changed = tag.textContent?.trim() !== (next ?? CURRENT_VERSION);
      setText(tag, next ?? CURRENT_VERSION);
      if (changed) flash(tag);
    }
    drawLanes(r);
    renderApi(r);
    renderLog(r);
    renderExamples(r);
    applyTokens(fig, resolve(TOKENS, { overrides: overrides(r) }));
  };

  onChoice(fig, update);
  if (changes) onBoxChange(changes, () => drawLanes(release(choiceValues(fig))));
}
