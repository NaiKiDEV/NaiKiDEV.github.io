import { andThen, map, parseJson, toUser, unwrapOr, type Result } from "./result.ts";
import { parserFor, unwrap, type Mistake } from "./broken.ts";

export const FIGURE = "result";

export type Part = "parse" | "user" | "name" | "fallback";
export type Track = "ok" | "err";

export interface Step {
  readonly part: Part;
  readonly call: string;
  readonly from: Track;
  readonly to: Track | "throw";
  readonly ran: boolean;
  readonly output: string;
}

export interface Sample {
  readonly label: string;
  readonly input: string;
}

export const SAMPLES: readonly Sample[] = [
  { label: "valid user", input: '{"id":"7","name":"Ada"}' },
  { label: "missing name", input: '{"id":"7"}' },
  { label: "broken JSON", input: '{"id":"7",' },
  { label: "with message", input: '{"id":"7","name":"Ada","message":"hi"}' },
];

export const SAMPLE_FOR: Record<Mistake, string> = {
  guess: SAMPLES[3].input,
  "typed-catch": SAMPLES[2].input,
  unwrap: SAMPLES[1].input,
};

function show(value: unknown): string {
  if (value instanceof Error) return `${value.name}(${JSON.stringify(value.message)})`;
  if (Array.isArray(value)) return `[${value.map(show).join(", ")}]`;
  if (typeof value === "object" && value !== null) {
    const fields = Object.entries(value).map(([key, field]) => `${key}: ${show(field)}`);
    return fields.length === 0 ? "{}" : `{ ${fields.join(", ")} }`;
  }
  if (value === undefined) return "undefined";
  return JSON.stringify(value);
}

const showResult = (r: Result<unknown, unknown>): string => (r.ok ? `Ok(${show(r.value)})` : `Err(${show(r.error)})`);

const track = (r: Result<unknown, unknown>): Track => (r.ok ? "ok" : "err");

function finish(named: Result<string, unknown>, mistake: Mistake | null): Step {
  const from = track(named);
  if (mistake !== "unwrap") {
    return { part: "fallback", call: 'unwrapOr(..., "anonymous")', from, to: "ok", ran: true, output: show(unwrapOr(named, "anonymous")) };
  }
  try {
    return { part: "fallback", call: "unwrap(...)", from, to: "ok", ran: true, output: show(unwrap(named)) };
  } catch (thrown) {
    return { part: "fallback", call: "unwrap(...)", from, to: "throw", ran: true, output: `throws ${show(thrown)}` };
  }
}

export function trace(input: string, mistake: Mistake | null): readonly Step[] {
  const parse = parserFor(mistake, parseJson);
  let userRan = false;
  let nameRan = false;

  const parsed = parse(input);
  const user = andThen(parsed, (data) => {
    userRan = true;
    return toUser(data);
  });
  const named = map(user, (u) => {
    nameRan = true;
    return u.name;
  });

  return [
    { part: "parse", call: "parseJson(input)", from: "ok", to: track(parsed), ran: true, output: showResult(parsed) },
    { part: "user", call: "andThen(..., toUser)", from: track(parsed), to: track(user), ran: userRan, output: showResult(user) },
    { part: "name", call: "map(..., (u) => u.name)", from: track(user), to: track(named), ran: nameRan, output: showResult(named) },
    finish(named, mistake),
  ];
}
