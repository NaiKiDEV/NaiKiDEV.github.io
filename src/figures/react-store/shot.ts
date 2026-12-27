export interface Field {
  readonly text: string;
  readonly used: boolean;
}

export interface Shot {
  readonly ref: number | null;
  readonly fields: readonly Field[];
}

export type Refs = (value: object) => number;

export function createRefs(): Refs {
  const known = new WeakMap<object, number>();
  let last = 0;
  return (value) => {
    const seen = known.get(value);
    if (seen !== undefined) return seen;
    last += 1;
    known.set(value, last);
    return last;
  };
}

export function shotOf(refs: Refs, value: unknown, uses?: string): Shot {
  if (typeof value !== "object" || value === null) {
    return { ref: null, fields: [{ text: JSON.stringify(value), used: true }] };
  }
  return {
    ref: refs(value),
    fields: Object.entries(value).map(([key, field]) => ({ text: String(field), used: uses === undefined || uses === key })),
  };
}

export const usedText = (shot: Shot): string =>
  shot.fields
    .filter((field) => field.used)
    .map((field) => field.text)
    .join(", ");

export function show(value: unknown): string {
  if (typeof value === "object" && value !== null) {
    return `{ ${Object.entries(value)
      .map(([key, field]) => `${key}: ${show(field)}`)
      .join(", ")} }`;
  }
  return JSON.stringify(value);
}
