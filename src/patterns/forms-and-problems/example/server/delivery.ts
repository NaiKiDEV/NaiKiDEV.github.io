import { validate, type Delivery } from "../shared/delivery";
import { PROBLEMS, type FieldProblem } from "../shared/problem";
import { noContent, problem } from "./respond";

export interface Area {
  covers(postcode: string): Promise<boolean>;
}

function read(body: unknown): Delivery {
  const b = (body ?? {}) as Record<string, unknown>;
  const text = (key: string) =>
    typeof b[key] === "string" ? (b[key] as string) : "";
  return {
    name: text("name"),
    email: text("email"),
    postcode: text("postcode"),
  };
}

export async function handleDelivery(
  request: Request,
  area: Area,
): Promise<Response> {
  const delivery = read(await request.json());
  const errors: FieldProblem[] = Object.entries(
    validate(delivery),
  ).map(([field, detail]) => ({ pointer: `/${field}`, detail }));

  if (errors.length === 0) {
    let covered: boolean;
    try {
      covered = await area.covers(delivery.postcode);
    } catch {
      return problem({
        type: PROBLEMS.unavailable,
        title: "We can't check postcodes right now",
        status: 503,
        detail: "Try again in a minute.",
      });
    }
    if (!covered) {
      errors.push({
        pointer: "/postcode",
        detail: "We don't deliver to this postcode yet.",
      });
    }
  }

  if (errors.length > 0) {
    return problem({
      type: PROBLEMS.invalid,
      title: "Some details need another look",
      status: 422,
      errors,
    });
  }
  return noContent();
}
