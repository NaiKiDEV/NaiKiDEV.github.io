import { imageName, mountBytes, parseDockerfile, type Cache, type CacheEntry, type Plan, type Step, type World } from "./model.ts";

export type Fate = "cached" | "made" | "shared" | "idle" | "error" | "blocked";
export type Slot = "match" | "stale" | "dropped" | "empty";
export type MarkKind = "mb" | "part" | "file";

export interface Mark {
  readonly kind: MarkKind;
  readonly input: number;
}

export interface Layer {
  readonly step: number;
  readonly stage: number;
  readonly line: number;
  readonly fate: Fate;
  readonly first: boolean;
  readonly why: string;
  readonly text: string;
  readonly short: string;
  readonly seconds: number;
  readonly bytes: number;
  readonly marks: readonly Mark[];
  readonly slot: Slot;
  readonly stale: readonly Mark[][];
  readonly changed: readonly string[];
  readonly image: string;
  readonly mounts: readonly string[];
  readonly takes: readonly number[];
  readonly key: string;
}

export interface ConfigLine {
  readonly step: number;
  readonly line: number;
  readonly text: string;
}

export interface Column {
  readonly stage: number;
  readonly name: string;
  readonly needed: boolean;
  readonly target: boolean;
  readonly base: number;
  readonly inherited: readonly number[];
  readonly layers: readonly Layer[];
  readonly config: readonly ConfigLine[];
  readonly bytes: number;
}

export interface InputMark {
  readonly file: number;
  readonly kind: MarkKind;
}

export interface InputFile {
  readonly path: string;
  readonly size: number;
  readonly sent: boolean;
  readonly changed: boolean;
}

export interface InputGroup {
  readonly name: string;
  readonly files: readonly number[];
  readonly marks: readonly number[];
  readonly changed: string;
  readonly sent: boolean;
  readonly bytes: number;
}

export interface BaseImage {
  readonly name: string;
  readonly digest: string;
  readonly pinned: boolean;
  readonly moved: boolean;
}

export interface MountStore {
  readonly id: string;
  readonly bytes: number;
  readonly warm: boolean;
}

export interface Scene {
  readonly plan: Plan;
  readonly columns: readonly Column[];
  readonly layers: ReadonlyMap<number, Layer>;
  readonly files: readonly InputFile[];
  readonly marks: readonly InputMark[];
  readonly groups: readonly InputGroup[];
  readonly images: readonly BaseImage[];
  readonly mounts: readonly MountStore[];
  readonly entries: number;
  readonly unused: number;
  readonly previous: number;
  readonly origin: "builder" | "min" | "max";
}

export interface SceneInput {
  readonly plan: Plan;
  readonly dockerfile: string;
  readonly world: World;
  readonly cache: Cache;
  readonly changed: ReadonlySet<string>;
  readonly moved: ReadonlySet<string>;
  readonly digests: ReadonlyMap<string, string>;
  readonly dropped: ReadonlySet<string>;
  readonly previous: number;
  readonly origin: Scene["origin"];
}

const MB = 1_000_000;

function dotsOf(bytes: number): number {
  return Math.round(bytes / MB);
}

function marksOf(bytes: number): Mark[] {
  const n = dotsOf(bytes);
  if (n > 0) return Array.from({ length: n }, () => ({ kind: "mb", input: -1 }));
  return bytes > 0 ? [{ kind: "part", input: -1 }] : [];
}

function base(path: string): string {
  const clean = path.replace(/\/+$/, "");
  return clean.slice(clean.lastIndexOf("/") + 1) || path;
}

function plainText(step: Step): string {
  return step.text.replace(/\s--(mount|network|security|platform|chown|chmod|checksum)=\S+/g, (_, flag: string) => (flag === "mount" ? " --mount" : "")).replace(/(\s--mount)+/g, "$1");
}

function shortText(step: Step): string {
  const words = step.text.split(" ").slice(1).filter((w) => !w.startsWith("--"));
  if (step.keyword === "RUN") return words.join(" ").split(/\s*(?:&&|;|\|\|)\s*/)[0] || "RUN";
  if (step.keyword === "COPY" || step.keyword === "ADD") {
    const from = words.slice(0, Math.max(1, words.length - 1)).map(base);
    return from[0] === "." ? `${step.keyword} .` : from.join(" ");
  }
  if (step.keyword === "FROM") return base(words[0] ?? "");
  return `${step.keyword} ${words.join(" ")}`;
}

function whyText(step: Step): string {
  const reason = step.reason.split(", cache mount")[0] ?? "";
  const file = /^(changed|added|removed): (.+?)(?: \+(\d+))?$/.exec(reason);
  if (file) return `${file[2]}${file[3] ? ` and ${file[3]} more` : ""} ${file[1]}`;
  if (reason === "previous step rebuilt") return "previous step ran";
  if (reason === "not in cache") return "not in the cache";
  return reason;
}

function fateOf(step: Step): Fate {
  switch (step.state) {
    case "cached":
      return "cached";
    case "run":
      return "made";
    case "shared":
      return "shared";
    case "error":
      return "error";
    case "blocked":
      return "blocked";
    default:
      return "idle";
  }
}

const LAYERS = new Set(["FROM", "RUN", "COPY", "ADD", "WORKDIR"]);

export function sceneOf(input: SceneInput): Scene {
  const { plan, world, cache } = input;
  const files: InputFile[] = world.files.map((f) => ({ path: f.path, size: f.size, sent: !plan.ignored.has(f.path), changed: input.changed.has(f.path) && (!plan.ignored.has(f.path) || !(f.path in world.texts)) }));
  const marks: InputMark[] = [];
  const byFile: number[][] = files.map((f, file) => {
    const n = dotsOf(f.size);
    return Array.from({ length: Math.max(1, n) }, () => marks.push({ file, kind: n ? "mb" : "file" }) - 1);
  });
  const groups: InputGroup[] = [];
  const tops = [...new Set(files.map((f) => f.path.split("/")[0] ?? f.path))];
  for (const name of tops) {
    const own = files.flatMap((f, i) => (f.path === name || f.path.startsWith(`${name}/`) ? [i] : []));
    groups.push({
      name,
      files: own,
      marks: own.flatMap((i) => byFile[i] ?? []),
      changed: files[own.find((i) => files[i]?.changed) ?? -1]?.path ?? "",
      sent: own.some((i) => files[i]?.sent),
      bytes: own.reduce((sum, i) => sum + (files[i]?.size ?? 0), 0),
    });
  }
  const indexOf = new Map(files.map((f, i) => [f.path, i]));

  const keys = new Set(plan.steps.filter((s) => s.key && s.state !== "skip").map((s) => s.key));
  const stale = new Map<string, CacheEntry[]>();
  let unused = 0;
  for (const e of cache.entries.values()) {
    if (keys.has(e.key)) continue;
    unused += 1;
    stale.set(e.slot, [...(stale.get(e.slot) ?? []), e]);
  }

  const inputMarks = (paths: readonly string[]): Mark[] => paths.flatMap((p) => byFile[indexOf.get(p) ?? -1] ?? []).map((m) => ({ kind: marks[m]?.kind ?? "file", input: m }));
  const entryMarks = (e: CacheEntry): Mark[] => {
    const own = inputMarks(Object.keys(e.inputs).filter((k) => k.startsWith("file:")).map((k) => k.slice(5)));
    return own.length ? own : marksOf(e.bytes);
  };

  const layers = new Map<number, Layer>();
  const layerOf = (step: Step, index: number): Layer => {
    const fate = fateOf(step);
    const older = (step.slot ? (stale.get(step.slot) ?? []) : []).toSorted((a, b) => b.at - a.at).map(entryMarks);
    const copied = inputMarks(step.files);
    const own = copied.length ? copied : marksOf(step.bytes);
    const layer: Layer = {
      step: index,
      stage: step.stage,
      line: step.line,
      fate,
      first: cache.entries.size > 0 && step.state === "run" && !step.reason.startsWith("previous step rebuilt"),
      why: input.dropped.has(step.slot) && step.reason.startsWith("not in cache") ? "not in the imported cache" : whyText(step),
      text: plainText(step),
      short: shortText(step),
      seconds: step.seconds,
      bytes: step.bytes,
      marks: own,
      slot: fate === "cached" ? "match" : older.length ? "stale" : input.dropped.has(step.slot) ? "dropped" : "empty",
      stale: older,
      changed: step.state === "run" ? step.files.filter((p) => input.changed.has(p)) : [],
      image: step.image,
      mounts: step.mounts,
      takes: step.takes,
      key: step.key,
    };
    layers.set(index, layer);
    return layer;
  };

  const columns: Column[] = plan.stages.map((stage) => {
    const own: Layer[] = [];
    const config: ConfigLine[] = [];
    plan.steps.forEach((step, i) => {
      if (step.stage !== stage.index) return;
      const continues = step.keyword === "FROM" && stage.base >= 0;
      if ((LAYERS.has(step.keyword) && !continues) || step.state === "error") own.push(layerOf(step, i));
      else if (!continues && step.keyword !== "ARG") config.push({ step: i, line: step.line, text: plainText(step) });
    });
    return { stage: stage.index, name: stage.name, needed: stage.needed, target: stage.index === plan.target, base: stage.base, inherited: [], layers: own, config, bytes: stage.bytes };
  });
  const chainOf = (stage: number): number[] => {
    const c = columns[stage];
    return c ? [...(c.base >= 0 ? chainOf(c.base) : []), ...c.layers.map((l) => l.step)] : [];
  };
  const configOf = (stage: number): readonly ConfigLine[] => {
    const c = columns[stage];
    return c ? [...(c.base >= 0 ? configOf(c.base) : []), ...c.config] : [];
  };
  const whole = columns.map((c) => ({ ...c, inherited: c.base >= 0 ? chainOf(c.base) : [], config: configOf(c.stage) }));

  const images: BaseImage[] = plan.bases.toSorted((a, b) => Number(input.moved.has(b)) - Number(input.moved.has(a))).map((name) => ({
    name,
    digest: input.digests.get(name) ?? "",
    pinned: parseDockerfile(input.dockerfile).some((ins) => ins.raw.includes("@sha256:") && imageName(ins.args.split(" ")[0] ?? "") === name),
    moved: input.moved.has(name),
  }));

  const mounts = new Map<string, MountStore>();
  for (const step of plan.steps) {
    for (const id of step.mounts) {
      const bytes = Math.max(mounts.get(id)?.bytes ?? 0, mountBytes(step.text));
      mounts.set(id, { id, bytes, warm: cache.mounts.has(id) });
    }
  }

  return {
    plan,
    columns: whole,
    layers,
    files,
    marks,
    groups,
    images,
    mounts: [...mounts.values()],
    entries: cache.entries.size,
    unused,
    previous: input.previous,
    origin: input.origin,
  };
}
