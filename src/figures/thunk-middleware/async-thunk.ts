import type { Thunk } from "./thunk.ts";

export interface SerializedError {
  readonly name?: string;
  readonly message?: string;
  readonly stack?: string;
  readonly code?: string;
}

export interface Meta<Arg> {
  readonly arg: Arg;
  readonly requestId: string;
}

export interface Pending<P extends string, Arg> {
  readonly type: `${P}/pending`;
  readonly meta: Meta<Arg>;
}

export interface Fulfilled<P extends string, Arg, R> {
  readonly type: `${P}/fulfilled`;
  readonly payload: R;
  readonly meta: Meta<Arg>;
}

export interface Rejected<P extends string, Arg> {
  readonly type: `${P}/rejected`;
  readonly error: SerializedError;
  readonly meta: Meta<Arg> & { readonly aborted: boolean; readonly condition: boolean };
}

export type Settled<P extends string, Arg, R> = Fulfilled<P, Arg, R> | Rejected<P, Arg>;

export type AsyncAction<P extends string, Arg, R> = Pending<P, Arg> | Settled<P, Arg, R>;

export interface ThunkApi<S, E> {
  readonly getState: () => S;
  readonly extra: E;
  readonly signal: AbortSignal;
  readonly requestId: string;
}

export interface AsyncThunkOptions<Arg, S, E> {
  readonly condition?: (arg: Arg, api: { readonly getState: () => S; readonly extra: E }) => boolean;
}

export interface Request<P extends string, Arg, R> extends Promise<Settled<P, Arg, R>> {
  readonly requestId: string;
  abort(reason?: unknown): void;
  unwrap(): Promise<R>;
}

export function createAsyncThunk<P extends string, Arg, R, S, E>(
  prefix: P,
  run: (arg: Arg, api: ThunkApi<S, E>) => Promise<R>,
  options: AsyncThunkOptions<Arg, S, E> = {},
) {
  const types = {
    pending: `${prefix}/pending`,
    fulfilled: `${prefix}/fulfilled`,
    rejected: `${prefix}/rejected`,
  } as const;

  const start =
    (arg: Arg, signal?: AbortSignal): Thunk<S, E, Request<P, Arg, R>> =>
    (dispatch, getState, extra) => {
      const requestId = crypto.randomUUID();
      const controller = new AbortController();
      const abort = (reason?: unknown) => controller.abort(reason);
      const forward = () => abort(signal?.reason);

      const rejected = (error: unknown, condition = false): Rejected<P, Arg> => ({
        type: types.rejected,
        error: serializeError(error),
        meta: { arg, requestId, aborted: controller.signal.aborted, condition },
      });

      const settle = async (): Promise<Settled<P, Arg, R>> => {
        if (options.condition?.(arg, { getState, extra }) === false) {
          return rejected({ name: "ConditionError", message: "Skipped by condition" }, true);
        }
        if (signal?.aborted) forward();
        signal?.addEventListener("abort", forward, { once: true });
        dispatch({ type: types.pending, meta: { arg, requestId } });
        let result: Settled<P, Arg, R>;
        try {
          const payload = await Promise.race([
            run(arg, { getState, extra, signal: controller.signal, requestId }),
            whenAborted(controller.signal),
          ]);
          result = { type: types.fulfilled, payload, meta: { arg, requestId } };
        } catch (error) {
          result = rejected(error);
        } finally {
          signal?.removeEventListener("abort", forward);
        }
        dispatch(result);
        return result;
      };

      const promise = settle();
      return Object.assign(promise, { requestId, abort, unwrap: () => promise.then(unwrap) });
    };

  return Object.assign(start, types);
}

function whenAborted(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    if (signal.aborted) reject(signal.reason);
    else signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
}

function unwrap<R>(action: Settled<string, unknown, R>): R {
  if ("error" in action) throw action.error;
  return action.payload;
}

export function serializeError(error: unknown): SerializedError {
  if (typeof error !== "object" || error === null) return { message: String(error) };
  const source = error as Partial<Record<keyof SerializedError, unknown>>;
  const plain: { -readonly [K in keyof SerializedError]: string } = {};
  for (const key of ["name", "message", "stack", "code"] as const) {
    const value = source[key];
    if (typeof value === "string") plain[key] = value;
  }
  return plain;
}
