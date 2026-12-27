import { boardOf, type Board } from "./board.ts";
import { execute, plan, replay, stores, type History, type Step } from "./history.ts";
import { run, type Result } from "./model.ts";
import { sheetOf, type Sheet } from "./origins.ts";
import { PAST, type HelmPreset, type Past } from "./project.ts";

export type FileTexts = Readonly<Record<string, string>>;

export class Snapshot {
  readonly files: FileTexts;
  readonly command: string;
  readonly ran: boolean;
  readonly history: History | null;
  readonly result: Result;
  private boardCache: Board | null = null;
  private sheetCache: Sheet | null = null;

  constructor(files: FileTexts, command: string, history: History | null, ran = false) {
    this.files = files;
    this.command = command;
    this.history = history;
    this.ran = ran && history !== null && history.revisions.length > 0;
    const last = history?.revisions[history.revisions.length - 1];
    this.result = this.ran && last ? last.result : history ? plan(history, { files, command }) : run(files, command);
  }

  get drawable(): boolean {
    return this.result.sources.length > 0 && this.result.stage !== "command" && this.result.stage !== "values";
  }

  get board(): Board {
    return (this.boardCache ??= boardOf(this.result));
  }

  get sheet(): Sheet {
    return (this.sheetCache ??= sheetOf(this.result));
  }

  get candidate(): Result | null {
    return this.ran ? null : this.result;
  }

  get stores(): boolean {
    return stores(this.result);
  }

  withHistory(): Snapshot {
    if (this.history) return this;
    return new Snapshot(this.files, this.command, stored(PAST, this.files));
  }

  execute(): Snapshot {
    const open = this.withHistory();
    const history = open.history ? execute(open.history, { files: this.files, command: this.command }) : null;
    return new Snapshot(this.files, this.command, history, true);
  }
}

const replays = new WeakMap<readonly Past[], { files: FileTexts; history: History }>();

function stored(past: readonly Past[], files: FileTexts): History {
  const known = replays.get(past);
  if (known?.files === files) return known.history;
  const history = replay(past.map((p): Step => ({ command: p.command, files: { ...files, ...p.changes } })));
  replays.set(past, { files, history });
  return history;
}

export function fromPreset(p: HelmPreset): Snapshot {
  const open = new Snapshot(p.files, p.command, p.past ? stored(p.past, p.files) : null);
  return p.ran ? open.execute() : open;
}

export function beforePreset(p: HelmPreset): Snapshot | null {
  if (p.ran) return new Snapshot(p.files, p.command, p.past ? stored(p.past, p.files) : null);
  if (!p.before) return null;
  return new Snapshot({ ...p.files, ...p.before.changes }, p.before.command ?? p.command, null);
}
