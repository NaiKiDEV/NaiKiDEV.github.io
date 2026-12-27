import { el } from "./elements.ts";
import { digestOf, type Plan } from "./model.ts";
import { EDITABLE, FILES } from "./project.ts";
import { megabytes } from "./words.ts";

interface PanelState {
  readonly plan: Plan;
  readonly dockerfile: string;
  readonly versions: Readonly<Record<string, number>>;
  readonly registry: Readonly<Record<string, number>>;
  readonly built: { readonly versions: Readonly<Record<string, number>>; readonly registry: Readonly<Record<string, number>> };
}

export class FilesPanel {
  readonly root = el("div", "dk-files");
  private readonly change: (path: string) => void;
  private readonly update: (ref: string) => void;

  constructor(change: (path: string) => void, update: (ref: string) => void) {
    this.change = change;
    this.update = update;
  }

  private button(text: string, label: string, act: () => void): HTMLButtonElement {
    const b = el("button", "tl-btn tl-btn-small", text);
    b.type = "button";
    b.setAttribute("aria-label", label);
    b.addEventListener("click", () => {
      act();
      [...this.root.querySelectorAll<HTMLButtonElement>("button")].find((x) => x.getAttribute("aria-label") === label)?.focus({ preventScroll: true });
    });
    return b;
  }

  render(s: PanelState): void {
    const frag = document.createDocumentFragment();
    const total = FILES.reduce((sum, f) => sum + f.size, 0);
    frag.append(el("p", "dk-sub", `Project directory ${megabytes(total)}, build context ${megabytes(s.plan.contextBytes)}`));
    for (const f of FILES) {
      const row = el("div", "dk-file");
      row.dataset.path = f.path;
      const ignored = s.plan.ignored.has(f.path);
      row.dataset.ignored = String(ignored);
      const changed = (s.versions[f.path] ?? 0) !== (s.built.versions[f.path] ?? 0);
      row.append(el("span", "dk-path", f.path), el("span", "dk-size", megabytes(f.size)), el("span", "dk-in", ignored ? "ignored" : "in context"), el("span", "dk-changed", changed ? "changed" : ""));
      row.append(EDITABLE.has(f.path) ? this.button("Change", `Change ${f.path}`, () => this.change(f.path)) : el("span", "dk-slot"));
      frag.append(row);
    }
    frag.append(el("p", "dk-sub", "Base images in the registry"));
    for (const ref of new Set([...s.plan.bases, ...Object.keys(s.registry)])) {
      const row = el("div", "dk-file dk-base");
      const gen = s.registry[ref] ?? 0;
      const pinned = new RegExp(`${ref.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&").replace(/:latest$/, "(:latest)?")}@sha256:`).test(s.dockerfile);
      row.append(
        el("span", "dk-path", ref),
        el("span", "dk-size", digestOf(ref, gen).slice(0, 19)),
        el("span", "dk-in", pinned ? "pinned here" : "by tag"),
        el("span", "dk-changed", gen !== (s.built.registry[ref] ?? 0) ? "updated" : ""),
        this.button("Update", `Publish a new image under ${ref}`, () => this.update(ref)),
      );
      frag.append(row);
    }
    this.root.replaceChildren(frag);
  }

  focus(paths: ReadonlySet<string>): void {
    for (const row of this.root.querySelectorAll<HTMLElement>(".dk-file")) row.classList.toggle("is-focus", paths.has((row.dataset.path ?? "").toLowerCase()));
  }
}
