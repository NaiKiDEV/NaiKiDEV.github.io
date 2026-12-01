import { err, mapErr, ok, type ParseError, type Result } from "./result.ts";

export type Mistake = "guess" | "typed-catch" | "unwrap";

export const MISTAKES: readonly Mistake[] = ["guess", "typed-catch", "unwrap"];

function looksLikeError(value: unknown): boolean {
  if (value instanceof Error) return true;
  return typeof value === "object" && value !== null && "name" in value && "message" in value;
}

function wrap<T>(value: T): Result<T, Error> {
  return looksLikeError(value) ? err(value as unknown as Error) : ok(value);
}

function attemptGuessing<T>(fn: () => T): Result<T> {
  try {
    return wrap(fn());
  } catch (thrown) {
    return wrap(thrown as T);
  }
}

function attemptTyped<T, E>(fn: () => T): Result<T, E> {
  try {
    return ok(fn());
  } catch (thrown) {
    return err(thrown as E);
  }
}

function parseJsonGuessing(input: string): Result<unknown, ParseError> {
  return mapErr(attemptGuessing(() => JSON.parse(input)), (e) => ({
    kind: "invalid-json",
    message: e.message,
  }));
}

function parseJsonTyped(input: string): Result<unknown, ParseError> {
  return attemptTyped<unknown, ParseError>(() => JSON.parse(input));
}

export function unwrap<T, E>(r: Result<T, E>): T {
  if (r.ok) return r.value;
  throw r.error;
}

export function parserFor(
  mistake: Mistake | null,
  correct: (input: string) => Result<unknown, ParseError>,
): (input: string) => Result<unknown, ParseError> {
  if (mistake === "guess") return parseJsonGuessing;
  if (mistake === "typed-catch") return parseJsonTyped;
  return correct;
}
