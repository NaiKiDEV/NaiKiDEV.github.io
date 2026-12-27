import { run, type Past, type Result } from "./model.ts";

export type Status = "deployed" | "superseded" | "failed";

export interface Revision extends Past {
  readonly number: number;
  readonly status: Status;
  readonly result: Result;
  readonly copyOf: number;
  readonly text: string;
}

export interface History {
  readonly revisions: readonly Revision[];
  readonly applied: number;
}

export interface Step {
  readonly command: string;
  readonly files: Readonly<Record<string, string>>;
}

export const EMPTY: History = { revisions: [], applied: 0 };
export const REPOSITORY = "registry.example.com/team/api";
export const TAGS: readonly string[] = ["1.4.0", "1.4.1", "1.4.2", "1.4.3"];
const KEEP = 10;

export function startsUp(manifest: string): boolean {
  const images = [...manifest.matchAll(/^\s*(?:- )?image:\s*["']?([^"'\s]+)["']?\s*$/gm)].map((m) => m[1] as string);
  return images.every((image) => {
    const at = image.lastIndexOf(":");
    return image.slice(0, at) === REPOSITORY && TAGS.includes(image.slice(at + 1));
  });
}

export function plan(history: History, step: Step): Result {
  return run(step.files, step.command, history.revisions);
}

export function stores(result: Result): boolean {
  return !result.error && result.command !== null && result.command.sub !== "template" && !result.command.flags.has("dry-run");
}

export function execute(history: History, step: Step): History {
  const result = plan(history, step);
  if (!stores(result) || !result.command || !result.release) return history;
  const { flags, sub, args } = result.command;
  const undo = flags.has("rollback-on-failure") || flags.has("atomic");
  const failed = (undo || flags.has("wait")) && !startsUp(result.manifest);
  const same = history.revisions.filter((r) => r.result.release?.name === result.release?.name && r.result.release?.namespace === result.release?.namespace);
  const last = same[same.length - 1];
  const number = result.release.revision;
  const copyOf = sub === "rollback" ? Number(args[1] ?? 0) || (last?.number ?? 1) - 1 : 0;
  const settle = (list: readonly Revision[], next: Revision): Revision[] => [
    ...list.map((r) => (next.status === "deployed" && r.status === "deployed" ? { ...r, status: "superseded" as const } : r)),
    next,
  ];
  let revisions = settle(same, { number, status: failed ? "failed" : "deployed", result, copyOf, text: step.command });
  if (failed && undo) {
    const good = same.findLast((r) => r.status === "deployed");
    if (!good) return EMPTY;
    revisions = settle(revisions, { number: number + 1, status: "deployed", result: { ...good.result, release: { ...result.release, revision: number + 1, mode: "rollback" } }, copyOf: good.number, text: `helm rollback ${result.release.name} ${good.number} -n ${result.release.namespace}` });
  }
  const keep = Number(flags.get("history-max")?.at(-1) ?? KEEP) || Infinity;
  while (revisions.length > keep) {
    const at = revisions.findIndex((r) => r.status !== "deployed");
    if (at < 0) break;
    revisions.splice(at, 1);
  }
  return { revisions, applied: revisions[revisions.length - 1]?.number ?? 0 };
}

export function replay(steps: readonly Step[]): History {
  return steps.reduce(execute, EMPTY);
}
