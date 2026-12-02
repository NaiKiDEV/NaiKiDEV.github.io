export interface Delivery {
  name: string;
  email: string;
  postcode: string;
}

export type Field = keyof Delivery;

export type FieldErrors = Partial<Record<Field, string>>;

export const FIELDS: readonly Field[] = ["name", "email", "postcode"];

export const EMPTY_DELIVERY: Delivery = {
  name: "",
  email: "",
  postcode: "",
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const POSTCODE = /^\d{5}$/;

const CHECKS: Record<Field, (value: string) => string | null> = {
  name: (v) => (v.trim() ? null : "Enter your name."),
  email: (v) =>
    EMAIL.test(v) ? null : "Enter an email like ana@example.com.",
  postcode: (v) =>
    POSTCODE.test(v) ? null : "A postcode has five digits.",
};

export function validate(delivery: Delivery): FieldErrors {
  const found = FIELDS.flatMap((field) => {
    const error = CHECKS[field](delivery[field]);
    return error ? [[field, error] as const] : [];
  });
  return Object.fromEntries(found);
}
