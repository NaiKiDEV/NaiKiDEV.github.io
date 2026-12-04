import { emitTrace } from "../../../pattern-kit/bus";

interface FieldError {
  readonly field: string;
  readonly text: string;
}

let submitted = false;
let answered = false;
let generation = 0;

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
  emitTrace({ layer: "presentation", piece: "form", label: "submit" });
  submitted = true;
  setTimeout(() => {
    if (!submitted) return;
    submitted = false;
    const invalid = host.querySelectorAll('input[aria-invalid="true"]').length;
    const label = `${invalid} ${invalid === 1 ? "field needs" : "fields need"} fixing`;
    emitTrace({ layer: "presentation", piece: "form", label, detail: describe(fieldErrors(host)), tone: "error" });
  }, 0);
}

export function noteRequestLeft(): number {
  if (submitted) {
    submitted = false;
    emitTrace({ layer: "presentation", piece: "form", label: "valid" });
  }
  return generation;
}

export function noteResponded(sentIn: number): void {
  if (sentIn === generation) answered = true;
}

export function readScreen(host: HTMLElement): void {
  if (!answered || host.querySelector("button:disabled")) return;
  answered = false;
  if (!host.querySelector("form")) {
    emitTrace({ layer: "presentation", piece: "form", label: text(host.querySelector("p")), tone: "return" });
    return;
  }
  const banner = text(host.querySelector('[role="alert"]'));
  if (banner) emitTrace({ layer: "presentation", piece: "form", label: banner, tone: "error" });
  for (const e of fieldErrors(host)) {
    emitTrace({ layer: "presentation", piece: "form", label: `${e.field}: ${e.text}`, tone: "error" });
  }
  if (!banner && fieldErrors(host).length === 0) {
    emitTrace({ layer: "presentation", piece: "form", label: "no errors shown", tone: "return" });
  }
}

export function resetTracing(): void {
  generation += 1;
  submitted = false;
  answered = false;
}

export function isScreenSettled(): boolean {
  return !submitted && !answered;
}
