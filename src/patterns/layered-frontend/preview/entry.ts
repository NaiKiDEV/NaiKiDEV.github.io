import { clearTraces, getLesson, subscribeLesson } from "../../../pattern-kit/bus";

const KEY = Symbol.for("naikidev.layered-frontend.entries");

export function watchEntries(): void {
  const host = globalThis as typeof globalThis & { [KEY]?: boolean };
  if (host[KEY]) return;
  host[KEY] = true;
  let seen = getLesson().step.entry;
  subscribeLesson(() => {
    const { step } = getLesson();
    if (step.entry === seen) return;
    seen = step.entry;
    if (step.play) clearTraces();
  });
}
