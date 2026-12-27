import type { Outcome, Recording } from "./recorder.ts";
import { seconds } from "./scale.ts";
import { frameAt, type SpanView } from "./simulate.ts";

const RECENT = 600;

const ENDINGS: Record<Outcome, string> = {
  ok: "finished",
  aborted: "was aborted",
  dropped: "was dropped",
  stale: "finished stale",
  failed: "failed",
};

const nameOf = (span: SpanView) => (span.label === span.lane ? span.label : `${span.lane} ${span.label}`);

export function describeRuns(recording: Recording, t: number): string {
  const { spans } = frameAt(recording, t);
  const running = spans
    .filter((span) => span.phase === "running")
    .map((span) => (span.cut === null ? nameOf(span) : `${nameOf(span)}, cancelled but still running`));
  const ended = spans.filter((span) => span.end !== null && span.outcome !== null);
  const latest = Math.max(...ended.map((span) => span.end ?? 0));
  const recent = ended
    .filter((span) => (span.end ?? 0) >= latest - RECENT)
    .map((span) => `${nameOf(span)} ${span.outcome ? ENDINGS[span.outcome] : "ended"}`);
  return [
    `At ${seconds(t)}.`,
    running.length > 0 ? `Running: ${running.join("; ")}.` : "Nothing running.",
    recent.length > 0 ? `Just ended: ${recent.join("; ")}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}
