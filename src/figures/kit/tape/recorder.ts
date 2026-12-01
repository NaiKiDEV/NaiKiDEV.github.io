export type Outcome = "ok" | "aborted" | "dropped" | "stale" | "failed";

export interface Span {
  readonly id: number;
  readonly lane: string;
  readonly label: string;
  readonly at: number;
  readonly start: number | null;
  readonly cut: number | null;
  readonly end: number | null;
  readonly outcome: Outcome | null;
  readonly parent: number | null;
  readonly tags: readonly string[];
}

export interface Mark {
  readonly id: number;
  readonly lane: string;
  readonly at: number;
  readonly label: string;
  readonly kind: string;
}

export interface Change {
  readonly at: number;
  readonly key: string;
  readonly value: unknown;
}

export interface Recording {
  readonly spans: readonly Span[];
  readonly marks: readonly Mark[];
  readonly changes: readonly Change[];
  readonly end: number;
}

export interface SpanOptions {
  readonly running?: boolean;
  readonly parent?: number;
  readonly tags?: readonly string[];
}

export interface SpanHandle {
  readonly id: number;
  begin(): void;
  cut(at?: number): void;
  end(outcome: Outcome, at?: number): void;
  tag(name: string): void;
  read(): Span;
}

export interface Recorder {
  now(): number;
  span(lane: string, label: string, options?: SpanOptions): SpanHandle;
  mark(lane: string, label: string, kind?: string): void;
  set(key: string, value: unknown): void;
}

export interface RecorderSession extends Recorder {
  open(): readonly SpanHandle[];
  finish(): Recording;
}

export function createRecorder(now: () => number): RecorderSession {
  const spans = new Map<number, Span>();
  const handles: SpanHandle[] = [];
  let marks: readonly Mark[] = [];
  let changes: readonly Change[] = [];
  let nextId = 1;
  let last = 0;

  const touch = () => {
    last = Math.max(last, now());
  };

  const patch = (id: number, next: (span: Span) => Partial<Span> | null) => {
    const span = spans.get(id);
    if (!span) return;
    const update = next(span);
    if (!update) return;
    spans.set(id, { ...span, ...update });
    touch();
  };

  return {
    now,
    span(lane, label, options = {}) {
      const id = nextId;
      nextId += 1;
      const at = now();
      spans.set(id, {
        id,
        lane,
        label,
        at,
        start: options.running ? at : null,
        cut: null,
        end: null,
        outcome: null,
        parent: options.parent ?? null,
        tags: options.tags ?? [],
      });
      touch();
      const handle: SpanHandle = {
        id,
        begin: () => patch(id, (span) => (span.start === null && span.end === null ? { start: now() } : null)),
        cut: (at = now()) => patch(id, (span) => (span.cut === null && span.end === null ? { cut: at } : null)),
        end: (outcome, at = now()) => patch(id, (span) => (span.end === null ? { end: at, outcome } : null)),
        tag: (name) => patch(id, (span) => (span.tags.includes(name) ? null : { tags: [...span.tags, name] })),
        read: () => spans.get(id) as Span,
      };
      handles.push(handle);
      return handle;
    },
    mark(lane, label, kind = "mark") {
      marks = [...marks, { id: nextId, lane, at: now(), label, kind }];
      nextId += 1;
      touch();
    },
    set(key, value) {
      changes = [...changes, { at: now(), key, value }];
      touch();
    },
    open: () => handles.filter((handle) => handle.read().end === null),
    finish: () => ({ spans: [...spans.values()], marks, changes, end: last }),
  };
}
