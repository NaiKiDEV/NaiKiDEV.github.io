import { PROBLEM_JSON, type Problem } from "../shared/problem";

export function problem(body: Problem): Response {
  return new Response(JSON.stringify(body), {
    status: body.status,
    headers: { "Content-Type": PROBLEM_JSON },
  });
}

export function noContent(): Response {
  return new Response(null, { status: 204 });
}
