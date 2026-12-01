type Ok<T> = { readonly ok: true; readonly value: T };
type Err<E> = { readonly ok: false; readonly error: E };
type Result<T, E = Error> = Ok<T> | Err<E>;

const ok = <T>(value: T): Ok<T> => ({ ok: true, value });
const err = <E>(error: E): Err<E> => ({ ok: false, error });

function toError(thrown: unknown): Error {
  if (thrown instanceof Error) return thrown;
  return new Error(`Non-error thrown: ${String(thrown)}`, { cause: thrown });
}

function attempt<T>(fn: () => T): Result<T> {
  try {
    return ok(fn());
  } catch (thrown) {
    return err(toError(thrown));
  }
}

async function attemptAsync<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return ok(await fn());
  } catch (thrown) {
    return err(toError(thrown));
  }
}

type ParseError =
  | { kind: "invalid-json"; message: string }
  | { kind: "missing-field"; field: string };

function parseJson(input: string): Result<unknown, ParseError> {
  return mapErr(attempt(() => JSON.parse(input)), (e) => ({
    kind: "invalid-json",
    message: e.message,
  }));
}

type User = { id: string; name: string };

const missing = (field: string): Err<ParseError> =>
  err({ kind: "missing-field", field });

function toUser(data: unknown): Result<User, ParseError> {
  const { id, name } = (data ?? {}) as Record<string, unknown>;
  if (typeof id !== "string") return missing("id");
  if (typeof name !== "string") return missing("name");
  return ok({ id, name });
}

const map = <T, U, E>(r: Result<T, E>, f: (value: T) => U): Result<U, E> =>
  r.ok ? ok(f(r.value)) : r;

const mapErr = <T, E, F>(r: Result<T, E>, f: (error: E) => F): Result<T, F> =>
  r.ok ? r : err(f(r.error));

const andThen = <T, U, E, F>(
  r: Result<T, E>,
  f: (value: T) => Result<U, F>,
): Result<U, E | F> => (r.ok ? f(r.value) : r);

const unwrapOr = <T, E>(r: Result<T, E>, fallback: T): T =>
  r.ok ? r.value : fallback;

const parseUser = (input: string) => andThen(parseJson(input), toUser);

const nameOf = (input: string) =>
  unwrapOr(map(parseUser(input), (u) => u.name), "anonymous");

export {
  andThen,
  attempt,
  attemptAsync,
  err,
  map,
  mapErr,
  nameOf,
  ok,
  parseJson,
  parseUser,
  toError,
  toUser,
  unwrapOr,
  type Err,
  type Ok,
  type ParseError,
  type Result,
  type User,
};
