import type { Emphasis } from "./build-view.ts";
import { el } from "./elements.ts";
import type { Plan } from "./model.ts";
import type { Scene } from "./scene.ts";
import { causedBy } from "./stack-view.ts";
import { counted, firstMiss, megabytes, seconds, summary } from "./words.ts";

const LEGEND: readonly (readonly [string, string])[] = [
  ["cached", "From the cache"],
  ["made", "New layer"],
  ["none", "Unused or not made"],
  ["changed", "Changed input"],
  ["copied", "Copy between stages"],
  ["dot", "1 dot is 1 MB"],
];

const STATES = { cached: "from the cache", run: "runs", shared: "shared", config: "no layer", stage: "continues a stage", skip: "not built", error: "fails", blocked: "not reached" };

export class Foot {
  readonly root = el("div", "dk-foot");
  readonly steps = el("ol", "visually-hidden");
  private readonly about = el("p", "dk-detail");
  private readonly line = el("span", "dk-detail-line");
  private readonly text = el("span", "dk-detail-text");
  private readonly why = el("span", "dk-detail-why");
  private readonly rows = el("dl", "dk-read");
  private readonly build = this.row("Next build", "dk-read-build");
  private readonly cache = this.row("Cache", "dk-read-cache");
  private readonly image = this.row("Image", "dk-read-image");
  private key = "";

  constructor() {
    const legend = el("div", "dk-legend");
    legend.setAttribute("aria-hidden", "true");
    for (const [kind, text] of LEGEND) {
      const item = el("span", "dk-key");
      item.dataset.kind = kind;
      item.append(el("i"), text);
      legend.append(item);
    }
    this.about.append(this.line, this.text, this.why);
    this.root.append(legend, this.about, this.rows);
    this.steps.setAttribute("aria-label", "Steps");
  }

  private row(label: string, cls: string): { dt: HTMLElement; dd: HTMLElement } {
    const pair = el("div", cls);
    const dt = el("dt", "", label);
    const dd = el("dd");
    pair.append(dt, dd);
    this.rows.append(pair);
    return { dt, dd };
  }

  list(p: Plan): void {
    const many = p.stages.length > 1;
    this.steps.replaceChildren(
      ...p.steps.map((s) =>
        el("li", "", [`Line ${s.line}`, many ? `stage ${p.stages[s.stage]?.name ?? ""}` : "", s.text, STATES[s.state], s.reason, seconds(s.seconds), s.bytes ? megabytes(s.bytes) : ""].filter(Boolean).join(", ")),
      ),
    );
  }

  readouts(scene: Scene, built: boolean, stored: number, short: boolean): void {
    const p = scene.plan;
    this.build.dt.textContent = built ? "Last build" : "Next build";
    this.build.dd.textContent = p.error ? "fails" : p.run === 0 ? "all steps cached" : `${p.run} run, ${p.cached} cached, ${seconds(p.wall)}`;
    this.build.dd.title = summary(p);
    this.cache.dd.textContent = scene.origin === "builder" ? counted(stored, "entry", "entries") : `${scene.entries} imported, ${stored} now`;
    this.image.dd.textContent = p.error ? "none" : short ? megabytes(p.bytes) : `${p.image.slice(0, 19)}, ${megabytes(p.bytes)}`;
    this.image.dd.title = p.error ? "" : `${p.image}, ${counted(p.layers, "layer", "layers")} on ${p.base}`;
    this.build.dd.dataset.error = this.image.dd.dataset.error = String(Boolean(p.error));
  }

  detail(scene: Scene, emphasis: Emphasis, running: number): void {
    const p = scene.plan;
    const own = emphasis.pointed >= 0 ? emphasis.pointed : running;
    const failed = p.steps.findIndex((s) => s.state === "error");
    const at = own >= 0 ? own : p.error ? failed : (firstMiss(scene)?.step ?? -1);
    const file = emphasis.files.size === 1 && own < 0 ? scene.files[[...emphasis.files][0] ?? -1] : undefined;
    const key = `${at} ${file?.path ?? ""} ${scene.entries} ${p.image} ${p.error} ${p.steps[at]?.text ?? ""} ${p.steps[at]?.reason ?? ""}`;
    if (key === this.key) return;
    this.key = key;
    if (file) {
      this.write("File", file.path, `${megabytes(file.size)}, ${file.sent ? "in the build context" : "left out by .dockerignore"}${file.changed ? ", changed" : ""}`);
      return;
    }
    const step = p.steps[at];
    const layer = scene.layers.get(at);
    if (!step) {
      this.write(p.error ? "Error" : "Cache", p.error || (p.run ? "Empty, so every step runs" : "Every step has a matching entry"), "", p.error ? "error" : "", true);
      return;
    }
    const state = layer ? layer.why || (layer.fate === "cached" ? "from the cache" : "") : step.state === "config" ? "only changes the config" : step.reason;
    const why = [state || (step.state === "skip" ? "not needed for this target" : ""), step.keyword !== "WORKDIR" && step.bytes ? megabytes(step.bytes) : "", seconds(step.seconds)];
    this.write(`Line ${step.line}`, step.text, why.filter(Boolean).join(", "), step.state === "error" ? "error" : layer && causedBy(layer) ? "changed" : "");
  }

  private write(line: string, text: string, why: string, tone = "", plain = false): void {
    this.line.textContent = line;
    this.text.textContent = this.text.title = text;
    this.why.textContent = why;
    this.about.dataset.tone = tone;
    this.about.dataset.plain = String(plain);
  }
}
