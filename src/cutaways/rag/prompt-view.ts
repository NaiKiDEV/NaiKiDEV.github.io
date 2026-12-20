import { dateText } from "./prompt.ts";
import { chunkLabel, chunkSegments, formatTokens, renderSegments, segments, type Segment, type ViewState } from "./scene.ts";

export const SLOTS = 10;

interface Slot {
  readonly el: HTMLElement;
  readonly num: HTMLElement;
  readonly label: HTMLElement;
  readonly text: HTMLElement;
  readonly tokens: HTMLElement;
  chunk: number | null;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

export class PromptView {
  readonly root: HTMLElement;
  private readonly meter: HTMLElement;
  private readonly total: HTMLElement;
  private readonly slots: Slot[] = [];
  onHover: (chunk: number | null) => void = () => {};

  constructor(root: HTMLElement) {
    this.root = root;
    const head = el("div", "rag-budget");
    this.meter = el("span", "rag-meter");
    this.meter.setAttribute("aria-hidden", "true");
    this.total = el("span", "rag-total");
    head.append(this.meter, this.total);
    const list = el("ol", "rag-blocks");
    list.setAttribute("aria-label", "Prompt");
    for (let i = 0; i < SLOTS; i++) {
      const li = el("li", "rag-block");
      const num = el("span", "rag-bnum");
      const label = el("span", "rag-blabel");
      const text = el("span", "rag-btext");
      const tokens = el("span", "rag-btok");
      li.append(num, label, text, tokens);
      const slot: Slot = { el: li, num, label, text, tokens, chunk: null };
      li.addEventListener("pointerenter", () => this.onHover(slot.chunk));
      list.append(li);
      this.slots.push(slot);
    }
    list.addEventListener("pointerleave", () => this.onHover(null));
    root.append(head, list);
  }

  update(v: ViewState): void {
    const { corpus, run } = v;
    const p = run.prompt;
    const t = v.terms;
    const variant = run.variant;
    const fill = p.budget > 0 && Number.isFinite(p.budget) ? Math.min(1, p.used / p.budget) : 0;
    this.meter.style.setProperty("--fill", fill.toFixed(3));
    this.meter.classList.toggle("is-token", t.has("budget") || t.has("tokens"));
    this.total.textContent = `${formatTokens(p.used)} of ${formatTokens(p.budget)} tokens`;
    this.total.classList.toggle("is-token", t.has("budget") || t.has("tokens"));

    type Fill = { kind: string; num: string; label: string; segs: readonly Segment[]; tokens: string; chunks: readonly number[]; token: boolean; more?: boolean };
    const rows: Fill[] = [];
    const lines = v.fullInstructions ? p.instructions.text.split(/(?<=\.)\s+/) : [p.instructions.text];
    const instructions = lines.length + p.sources.length + p.leftOut.length + 1 <= SLOTS ? lines : [p.instructions.text];
    instructions.forEach((text, i) =>
      rows.push({ kind: "instructions", num: "", label: i ? "" : "Instructions", segs: [{ head: false, text }], tokens: i ? "" : String(p.instructions.tokens), chunks: [], token: t.has("instructions"), more: i > 0 }),
    );
    for (const s of p.sources) {
      const doc = corpus.docs[s.doc];
      const names = s.chunks.map((c) => chunkLabel(corpus, variant, c).replace(`${doc.short} `, "")).join(", ");
      rows.push({
        kind: "source",
        num: `[${s.n}]`,
        label: `${doc.title}, ${s.chunks.length > 1 ? "chunks" : "chunk"} ${names}`,
        segs: run.settings.dates ? [{ head: true, text: `${dateText(doc)} ` }, ...segments(s.text)] : segments(s.text),
        tokens: String(s.tokens),
        chunks: s.chunks,
        token: t.has("sources"),
      });
    }
    for (const l of p.leftOut) {
      rows.push({
        kind: "left",
        num: "",
        label: `Left out, ${chunkLabel(corpus, variant, l.chunk)}`,
        segs: chunkSegments(corpus, variant, l.chunk),
        tokens: String(l.tokens),
        chunks: [l.chunk],
        token: t.has("left-out"),
      });
    }
    rows.push({ kind: "question", num: "", label: "Question", segs: [{ head: false, text: p.question.text }], tokens: String(p.question.tokens), chunks: [], token: t.has("question") });

    this.slots.forEach((slot, i) => {
      const r = rows[i];
      const chunks = r?.chunks ?? [];
      slot.chunk = chunks[0] ?? null;
      slot.el.dataset.kind = r?.kind ?? "empty";
      if (r?.more) slot.el.dataset.more = "";
      else delete slot.el.dataset.more;
      slot.num.textContent = r?.num ?? "";
      slot.label.textContent = r?.label ?? "";
      renderSegments(slot.text, r?.segs ?? []);
      slot.tokens.textContent = r?.tokens ?? "";
      slot.el.classList.toggle("is-token", Boolean(r?.token));
      slot.el.classList.toggle("is-hover", v.hover !== null && chunks.includes(v.hover));
      slot.el.classList.toggle("is-relevant", r?.kind === "source" && chunks.some((c) => run.relevant.has(c)));
    });
  }
}
