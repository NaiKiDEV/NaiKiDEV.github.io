import { CORES, Choice, FRAME_ORDER, KINDS, MODES, SHOWS, button, el } from "./controls.ts";
import type { Lines } from "./readout.ts";
import type { Show } from "./preset.ts";
import type { Page } from "./stage.ts";
import type { StorageKind } from "./storage.ts";
import type { Mode } from "./timeline.ts";

export interface PanelHooks {
  show(id: Show): void;
  storage(id: StorageKind): void;
  cores(n: number): void;
  mode(id: Mode): void;
  system(name: string): void;
  play(): void;
  stepSystem(): void;
  stepFrame(): void;
  slow(): void;
  act(): void;
}

export interface PanelState {
  readonly playing: boolean;
  readonly slow: boolean;
  readonly frame: string;
  readonly step: string;
  readonly show: Show;
  readonly kind: StorageKind;
  readonly cores: number;
  readonly mode: Mode;
  readonly system: string | null;
  readonly lines: Lines;
  readonly idToken: boolean;
  readonly action: string;
  readonly idle: boolean;
}

function put(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

export class Panel {
  readonly root: HTMLElement;
  readonly frame = el("div", "ecs-stage");
  readonly canvas = el("canvas", "ecs-canvas");
  private readonly play = button("cw-btn", "Play");
  private readonly slowly = button("cw-tab", "Slow");
  private readonly frameOut = el("span", "", "Frame 0");
  private readonly stepOut = el("span", "ecs-step");
  private readonly lineId = el("p", "ecs-line ecs-line-id");
  private readonly lineMore = el("p", "ecs-line");
  private readonly act: HTMLButtonElement;
  private readonly shows: Choice<Show>;
  private readonly kinds: Choice<StorageKind>;
  private readonly cores: Choice<string>;
  private readonly modes: Choice<Mode>;
  private readonly systems: Choice<string>;

  constructor(page: Page, hooks: PanelHooks) {
    this.root = el("div", `ecs ecs-${page}`);
    const stepSystem = button("cw-btn", "Step system");
    const stepFrame = button("cw-btn", "Step frame");
    const bar = el("div", "ecs-bar");
    const counter = el("span", "ecs-frame");
    counter.append(this.stepOut, this.frameOut);
    bar.append(this.play, stepSystem, stepFrame, this.slowly, counter);
    this.play.setAttribute("aria-pressed", "false");
    this.slowly.setAttribute("aria-pressed", "false");
    this.play.addEventListener("click", () => hooks.play());
    stepSystem.addEventListener("click", () => hooks.stepSystem());
    stepFrame.addEventListener("click", () => hooks.stepFrame());
    this.slowly.addEventListener("click", () => hooks.slow());

    this.shows = new Choice<Show>("Show", SHOWS[page], (id) => hooks.show(id), page === "storage" || page === "schedule" ? "is-phone" : "");
    this.kinds = new Choice<StorageKind>("Storage", KINDS, (id) => hooks.storage(id));
    this.cores = new Choice<string>("Cores", CORES, (id) => hooks.cores(Number(id)));
    this.modes = new Choice<Mode>("Run", MODES, (id) => hooks.mode(id));
    this.systems = new Choice<string>("System", FRAME_ORDER, (name) => hooks.system(name), "ecs-systems");
    const rows = el("div", "ecs-rows");
    rows.append(this.shows.root);
    if (page === "storage" || page === "queries") rows.append(this.kinds.root);
    if (page === "schedule") {
      const pair = el("div", "ecs-pair");
      pair.append(this.cores.root, this.modes.root);
      rows.append(pair);
    }
    rows.append(this.systems.root);

    this.canvas.setAttribute("role", "img");
    this.canvas.setAttribute("aria-label", "Entity component system");
    this.frame.append(this.canvas);

    const readout = el("div", "ecs-readout");
    const words = el("div", "ecs-words");
    words.append(this.lineId, this.lineMore);
    this.act = button("cw-btn ecs-act", page === "queries" ? "Despawn" : "Add Burning");
    this.act.addEventListener("click", () => hooks.act());
    readout.append(words);
    if (page !== "schedule") readout.append(this.act);
    this.root.append(bar, rows, this.frame, readout);
  }

  set(s: PanelState): void {
    put(this.frameOut, s.frame);
    put(this.stepOut, s.step);
    put(this.play, s.playing ? "Pause" : "Play");
    this.play.setAttribute("aria-pressed", String(s.playing));
    this.slowly.setAttribute("aria-pressed", String(s.slow));
    this.shows.set(s.show);
    this.kinds.set(s.kind);
    this.cores.set(String(s.cores));
    this.modes.set(s.mode);
    this.systems.set(s.system);
    this.lineId.classList.toggle("is-token", s.idToken);
    put(this.lineId, s.lines.id);
    put(this.lineMore, s.lines.more);
    put(this.act, s.action);
    this.act.disabled = s.idle;
  }

  describe(text: string): void {
    if (this.canvas.getAttribute("aria-label") !== text) this.canvas.setAttribute("aria-label", text);
  }
}
