import { emitTrace } from "../../../pattern-kit/bus";

interface FieldError {
  readonly field: string;
  readonly text: string;
}

let submitted: number | null = null;
let answered: number | null = null;
let generation = 0;

export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function text(el: Element | null): string {
  return (el?.textContent ?? "").trim();
}

function fieldErrors(host: HTMLElement): FieldError[] {
  return [...host.querySelectorAll("label")].flatMap((label) => {
    const message = text(label.querySelector("small"));
    const field = label.querySelector("input")?.name ?? "";
    return message ? [{ field, text: message }] : [];
  });
}

function describe(errors: readonly FieldError[]): string {
  return errors.map((e) => `${e.field}: ${e.text}`).join("\n");
}

export function noteSubmit(host: HTMLElement): void {
  const submit = emitTrace({ layer: "presentation", piece: "form", label: "submit", from: null });
  submitted = submit.id;
  setTimeout(() => {
    if (submitted !== submit.id) return;
    submitted = null;
    const invalid = host.querySelectorAll('input[aria-invalid="true"]').length;
    const rules = emitTrace({ layer: "logic", piece: "rules", label: `validate(): ${plural(invalid, "error")}`, tone: "error", from: submit.id });
    const label = `${plural(invalid, "field")} to fix`;
    emitTrace({ layer: "presentation", piece: "form", label, detail: describe(fieldErrors(host)), tone: "error", from: rules.id });
  }, 0);
}

export interface Sender {
  readonly generation: number;
  readonly cause: number | null;
}

export function noteRequestLeft(): Sender {
  if (submitted === null) return { generation, cause: null };
  const rules = emitTrace({ layer: "logic", piece: "rules", label: "validate(): ok", from: submitted });
  submitted = null;
  return { generation, cause: rules.id };
}

export function noteResponded(sender: Sender, answer: number): void {
  if (sender.generation === generation) answered = answer;
}

export function readScreen(host: HTMLElement): void {
  if (answered === null || host.querySelector("button:disabled")) return;
  const from = answered;
  answered = null;
  if (!host.querySelector("form")) {
    emitTrace({ layer: "presentation", piece: "form", label: text(host.querySelector("p")), tone: "return", from });
    return;
  }
  const banner = text(host.querySelector('[role="alert"]'));
  if (banner) emitTrace({ layer: "presentation", piece: "form", label: banner, tone: "error", from });
  for (const e of fieldErrors(host)) {
    emitTrace({ layer: "presentation", piece: "form", label: `${e.field}: ${e.text}`, tone: "error", from });
  }
  if (!banner && fieldErrors(host).length === 0) {
    emitTrace({ layer: "presentation", piece: "form", label: "no errors shown", tone: "return", from });
  }
}

export function resetTracing(): void {
  generation += 1;
  submitted = null;
  answered = null;
}

export function isScreenSettled(): boolean {
  return submitted === null && answered === null;
}
