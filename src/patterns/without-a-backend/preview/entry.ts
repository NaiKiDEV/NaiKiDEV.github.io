import { getLesson, subscribeLesson } from "../../../pattern-kit/bus";
import { setOnline } from "./demo";

const KEY = Symbol.for("naikidev.without-a-backend.entries");

export function watchEntries(): void {
  const host = globalThis as typeof globalThis & { [KEY]?: boolean };
  if (host[KEY]) return;
  host[KEY] = true;
  let seen = getLesson().step.entry;
  subscribeLesson(() => {
    const { step } = getLesson();
    if (step.entry === seen) return;
    seen = step.entry;
    if (step.play) setOnline(true);
  });
}
