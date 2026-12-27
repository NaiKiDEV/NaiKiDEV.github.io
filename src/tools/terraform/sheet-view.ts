import type { Row } from "./compare.ts";
import { el } from "./dom.ts";
import { fmt, short } from "./plan-text.ts";
import type { Scene } from "./scene.ts";
import { Sheet } from "./sheet.ts";

const HAS: Readonly<Record<string, string>> = { solid: "present", free: "present, not managed here", doomed: "present, to be destroyed", slot: "missing", stale: "present, the file has an error" };

function describeRow(r: Row): string {
  const where = [
    ["configuration", r.config],
    ["state", r.state],
    ["infrastructure", r.real],
  ] as const;
  const parts = where.filter(([, c]) => c).map(([name, c]) => `${name} ${c?.look === "slot" ? c.body : HAS[c?.look ?? "slot"]}`);
  const extra = [r.lost ? "deleted outside Terraform" : r.drift.length ? "changed outside Terraform" : "", r.action !== "none" && r.action !== "noop" ? `plan ${r.action}${r.blocked ? ", blocked" : ""}` : ""].filter(Boolean);
  return `${r.address || r.object}: ${[...parts, ...extra].join(", ")}`;
}

export class SheetView {
  readonly root = el("div", "tf-sheet");
  readonly sheet: Sheet;
  over = -1;
  scrolled = 0;
  private readonly scroller = el("div", "tf-scroll");
  private readonly tall = el("div", "tf-tall");
  private readonly canvas = el("canvas", "tf-canvas");
  private readonly tip = el("div", "tf-tip");
  private readonly rows: HTMLButtonElement[] = [];
  private scene: Scene | null = null;
  private view = 0;
  private readonly changed: () => void;

  constructor(onRow: (key: string) => void, changed: () => void) {
    this.changed = changed;
    this.sheet = new Sheet(this.canvas);
    this.canvas.setAttribute("role", "img");
    this.tip.hidden = true;
    this.tip.dataset.floating = "";
    this.tall.append(this.canvas);
    this.scroller.append(this.tall);
    this.root.append(this.scroller, this.tip);
    this.scroller.addEventListener("scroll", () => this.scroll(), { passive: true });
    this.tall.addEventListener("click", (event) => {
      const at = (event.target as HTMLElement).closest<HTMLElement>("[data-row]");
      if (at) onRow(at.dataset.row ?? "");
    });
    this.tall.addEventListener("pointermove", (event) => {
      if (event.pointerType === "mouse") this.point(event);
    });
    this.tall.addEventListener("pointerleave", () => this.leave());
    new ResizeObserver(() => this.measure()).observe(this.scroller);
    void document.fonts?.ready.then(() => this.measure(true));
  }

  private scroll(): void {
    this.scrolled = this.scroller.scrollTop;
    this.changed();
  }

  private measure(force = false): void {
    const w = this.scroller.clientWidth;
    const h = this.scroller.clientHeight;
    if (!w || !h || (!force && w === this.sheet.place?.width && h === this.view)) return;
    this.view = h;
    this.sheet.resize(w, h);
    this.fitRows();
    this.changed();
  }

  describe(scene: Scene): void {
    this.scene = scene;
    this.canvas.setAttribute("aria-label", `Configuration, state and infrastructure. ${scene.rows.map(describeRow).join(". ")}`);
    this.fitRows();
    this.leave();
  }

  private fitRows(): void {
    const l = this.sheet.place;
    const s = this.scene;
    if (!l || !s) return;
    this.tall.style.height = `${Math.max(this.view, l.height)}px`;
    while (this.rows.length > s.rows.length) this.rows.pop()?.remove();
    while (this.rows.length < s.rows.length) {
      const b = el("button", "tf-hit");
      b.type = "button";
      this.rows.push(b);
      this.tall.append(b);
    }
    s.rows.forEach((r, i) => {
      const b = this.rows[i];
      if (!b) return;
      b.dataset.row = r.key;
      b.style.top = `${l.rowY[i] ?? 0}px`;
      b.style.height = `${l.rowH}px`;
      b.setAttribute("aria-label", describeRow(r));
    });
  }

  choose(key: string): void {
    for (const b of this.rows) b.setAttribute("aria-pressed", String(b.dataset.row === key));
  }

  reveal(key: string): void {
    const l = this.sheet.place;
    const i = this.scene?.rows.findIndex((r) => r.key === key) ?? -1;
    if (!l || i < 0 || l.height <= this.view) return;
    const y = l.rowY[i] ?? 0;
    const top = this.scrolled;
    if (y - l.headH < top) this.scroller.scrollTop = Math.max(0, y - l.headH);
    else if (y + l.rowH > top + this.view) this.scroller.scrollTop = y + l.rowH - this.view;
  }

  private point(event: PointerEvent): void {
    const box = this.scroller.getBoundingClientRect();
    const x = event.clientX - box.left;
    const y = event.clientY - box.top;
    const hit = this.sheet.playing() ? null : this.sheet.hit(x, y + this.scroller.scrollTop);
    const row = hit ? hit.row : -1;
    if (row !== this.over) {
      this.over = row;
      this.changed();
    }
    const r = hit ? this.scene?.rows[hit.row] : undefined;
    const name = hit?.slot && hit.mark >= 0 ? r?.[hit.slot]?.marks[hit.mark]?.name : undefined;
    if (!r || !name) {
      this.tip.hidden = true;
      return;
    }
    const secret = name === "password";
    const text = [
      name,
      `configuration   ${r.values.config ? (name in r.values.config ? short(fmt(r.values.config[name], secret)) : "not set") : "no block"}`,
      `state           ${r.values.state ? short(fmt(r.values.state[name])) : "not in state"}`,
      `infrastructure  ${r.values.real ? short(fmt(r.values.real[name], secret)) : "no object"}`,
    ].join("\n");
    if (this.tip.textContent !== text) this.tip.textContent = text;
    this.tip.hidden = false;
    const w = this.tip.offsetWidth;
    const h = this.tip.offsetHeight;
    const left = Math.max(0, Math.min(box.width - w, x - w / 2));
    const top = y + 18 + h > box.height ? y - h - 12 : y + 18;
    this.tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  }

  private leave(): void {
    this.tip.hidden = true;
    if (this.over < 0) return;
    this.over = -1;
    this.changed();
  }
}
