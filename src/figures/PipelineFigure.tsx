
import { useMemo, useState } from "react";
import { andThen, attempt, err, map, mapErr, ok, unwrapOr, type Result } from "./result";
import "./figures.css";

type User = { id: string; name: string };
type ParseError = { kind: "invalid-json"; message: string } | { kind: "missing-field"; field: string };

const INPUTS = [
  { label: "Valid user", value: '{"id":"7","name":"Ada"}' },
  { label: "Missing name", value: '{"id":"7"}' },
  { label: "Broken JSON", value: '{"id":7,' },
] as const;

function parseJson(input: string): Result<unknown, ParseError> {
  return mapErr(attempt(() => JSON.parse(input) as unknown), (e) => ({ kind: "invalid-json" as const, message: e.message }));
}

function toUser(data: unknown): Result<User, ParseError> {
  if (typeof data !== "object" || data === null) return err({ kind: "missing-field", field: "id" });
  const { id, name } = data as Record<string, unknown>;
  if (typeof id !== "string") return err({ kind: "missing-field", field: "id" });
  if (typeof name !== "string") return err({ kind: "missing-field", field: "name" });
  return ok({ id, name });
}

interface Step {
  call: string;
  result: Result<unknown, unknown> | "skipped" | { final: string };
}

function show(value: unknown): string {
  return typeof value === "string" ? `"${value}"` : JSON.stringify(value);
}

function describeError(error: unknown): string {
  const e = error as ParseError;
  return e.kind === "invalid-json" ? `invalid-json` : `missing-field: ${e.field}`;
}

function run(input: string): Step[] {
  const parsed = parseJson(input);
  const user = andThen(parsed, toUser);
  const name = map(user, (u) => u.name);
  const final = unwrapOr(name, "anonymous");
  return [
    { call: "parseJson(input)", result: parsed },
    { call: "andThen(…, toUser)", result: parsed.ok ? user : "skipped" },
    { call: "map(…, u => u.name)", result: user.ok ? name : "skipped" },
    { call: 'unwrapOr(…, "anonymous")', result: { final: show(final) } },
  ];
}

export default function PipelineFigure() {
  const [inputIndex, setInputIndex] = useState(0);
  const steps = useMemo(() => run(INPUTS[inputIndex].value), [inputIndex]);

  return (
    <figure className="fig glass">
      <div className="fig-controls" role="radiogroup" aria-label="Input">
        {INPUTS.map((input, i) => (
          <button
            key={input.label}
            type="button"
            role="radio"
            aria-checked={i === inputIndex}
            className="fig-chip"
            onClick={() => setInputIndex(i)}
          >
            {input.label}
          </button>
        ))}
      </div>
      <p className="fig-input">
        <span>input</span> <code>{INPUTS[inputIndex].value}</code>
      </p>
      <ol className="pipe" aria-live="polite">
        {steps.map((step) => {
          const state =
            step.result === "skipped"
              ? "skipped"
              : "final" in step.result
                ? "final"
                : step.result.ok
                  ? "ok"
                  : "err";
          return (
            <li key={step.call} className={`pipe-step is-${state}`}>
              <code className="pipe-call">{step.call}</code>
              <span className="pipe-out">
                {state === "skipped" && "skipped, an earlier step failed"}
                {state === "final" && step.result !== "skipped" && "final" in step.result && step.result.final}
                {state === "ok" && step.result !== "skipped" && !("final" in step.result) && step.result.ok &&
                  `Ok(${show(step.result.value)})`}
                {state === "err" && step.result !== "skipped" && !("final" in step.result) && !step.result.ok &&
                  `Err(${describeError(step.result.error)})`}
              </span>
            </li>
          );
        })}
      </ol>
    </figure>
  );
}
