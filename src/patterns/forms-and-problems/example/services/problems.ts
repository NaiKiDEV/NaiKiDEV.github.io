import { FIELDS, type Field, type FieldErrors } from "../shared/delivery";
import { PROBLEM_JSON, type Problem } from "../shared/problem";

export function isProblem(res: Response): boolean {
  const type = res.headers.get("Content-Type") ?? "";
  return type.startsWith(PROBLEM_JSON);
}

function fieldAt(pointer: string): Field | null {
  const name = pointer.replace(/^\//, "");
  return FIELDS.find((f) => f === name) ?? null;
}

export function fieldErrors(problem: Problem): FieldErrors {
  const pairs = (problem.errors ?? []).flatMap((e) => {
    const field = fieldAt(e.pointer);
    return field ? [[field, e.detail] as const] : [];
  });
  return Object.fromEntries(pairs);
}

export function summary(problem: Problem): string | null {
  if (problem.errors?.length) return null;
  return [problem.title, problem.detail]
    .filter(Boolean)
    .join(". ");
}
