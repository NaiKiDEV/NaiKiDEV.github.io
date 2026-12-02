import type { Delivery, FieldErrors } from "../shared/delivery";
import type { Problem } from "../shared/problem";
import { fieldErrors, isProblem, summary } from "./problems";

export type Submitted =
  | { ok: true }
  | { ok: false; fields: FieldErrors; message: string | null };

export async function submitDelivery(
  delivery: Delivery,
): Promise<Submitted> {
  const res = await fetch("/api/delivery", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(delivery),
  });
  if (res.ok) return { ok: true };
  if (!isProblem(res)) {
    throw new Error(`/api/delivery answered ${res.status}`);
  }
  const problem = (await res.json()) as Problem;
  return {
    ok: false,
    fields: fieldErrors(problem),
    message: summary(problem),
  };
}
