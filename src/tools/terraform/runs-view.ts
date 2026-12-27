import { button, el } from "./dom.ts";
import { MODES, type Mode, type Outcome, type Race, type Run } from "./runs.ts";

interface Track {
  readonly root: HTMLElement;
  readonly wait: HTMLElement;
  readonly work: HTMLElement;
  readonly mark: HTMLElement;
  readonly result: HTMLElement;
}

const WORDS: Readonly<Record<Outcome, string>> = {
  applied: "applied",
  nothing: "nothing to do",
  refused: "refused, the saved plan is stale",
  failed: "failed, an object already exists",
};

function track(name: string): Track {
  const root = el("div", "tf-track");
  const line = el("div", "tf-track-line");
  const wait = el("span", "tf-track-wait");
  const work = el("span", "tf-track-work");
  const mark = el("span", "tf-track-mark");
  line.append(wait, work, mark);
  const result = el("p", "tf-track-result");
  root.append(el("span", "tf-track-name", name), line, result);
  return { root, wait, work, mark, result };
}

export class RunsView {
  readonly root = el("div", "tf-runs");
  readonly bar = el("div", "tf-modes");
  private readonly tabs: readonly HTMLButtonElement[];
  private readonly tracks: readonly [Track, Track] = [track("Run 1"), track("Run 2")];
  private race: Race | null = null;

  constructor(onMode: (mode: Mode) => void) {
    this.tabs = MODES.map((m) => {
      const b = button("tl-tab", m.label, () => onMode(m.id));
      b.dataset.mode = m.id;
      return b;
    });
    this.bar.append(...this.tabs);
    this.root.append(this.bar, this.tracks[0].root, this.tracks[1].root);
  }

  mode(mode: Mode): void {
    for (const t of this.tabs) t.setAttribute("aria-pressed", String(t.dataset.mode === mode));
  }

  set(race: Race | null): void {
    this.race = race;
    this.tracks.forEach((t, i) => {
      const run = race?.runs[i as 0 | 1];
      const total = race ? Math.max(race.runs[0].end, race.runs[1].end) : 1;
      const pc = (ms: number): string => `${((ms / total) * 100).toFixed(2)}%`;
      t.root.dataset.empty = String(!run);
      if (!run) {
        t.result.textContent = "";
        t.wait.style.transform = t.work.style.transform = "scaleX(0)";
        t.mark.style.opacity = "0";
        return;
      }
      t.wait.style.left = pc(run.start);
      t.wait.style.width = pc(run.from - run.start);
      t.work.style.left = pc(run.from);
      t.work.style.width = pc(run.end - run.from);
      t.mark.style.left = pc(run.end);
      t.root.dataset.outcome = run.outcome;
    });
  }

  at(t: number): void {
    const race = this.race;
    if (!race) return;
    this.tracks.forEach((view, i) => {
      const run = race.runs[i as 0 | 1];
      const grow = (from: number, to: number): string => `scaleX(${Math.max(0, Math.min(1, (t - from) / Math.max(1, to - from))).toFixed(4)})`;
      view.wait.style.transform = grow(run.start, run.from);
      view.work.style.transform = grow(run.from, run.end);
      const over = t >= run.end;
      view.mark.style.opacity = over ? "1" : "0";
      if (view.root.dataset.over !== String(over)) view.root.dataset.over = String(over);
      const text = describe(race, run, i, t);
      if (view.result.textContent !== text) view.result.textContent = text;
    });
  }
}

function describe(race: Race, run: Run, index: number, t: number): string {
  if (t < run.start) return race.mode === "saved" && index === 1 ? `saved plan, made from serial ${run.read}` : "not started";
  if (t < run.from) return race.mode === "lock" && index === 1 ? "waiting for the lock" : `reading serial ${run.read}`;
  if (t < run.end && run.outcome === "refused") return `comparing serial ${run.read} with serial ${race.state.serial}`;
  if (t < run.end) return race.mode === "open" ? `running, from serial ${run.read}` : `holds the lock, from serial ${run.read}`;
  if (run.outcome === "refused") return WORDS.refused;
  if (run.outcome === "failed") return WORDS.failed;
  const wrote = run.wrote === null ? "" : `, wrote serial ${run.wrote}`;
  return run.outcome === "nothing" ? `${WORDS.nothing}, from serial ${run.read}` : `${run.message}${wrote}`;
}
