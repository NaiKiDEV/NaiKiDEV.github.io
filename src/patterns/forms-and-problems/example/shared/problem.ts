export interface FieldProblem {
  pointer: string;
  detail: string;
}

export interface Problem {
  type: string;
  title: string;
  status: number;
  detail?: string;
  errors?: FieldProblem[];
}

export const PROBLEM_JSON = "application/problem+json";

export const PROBLEMS = {
  invalid: "https://shop.example/problems/invalid-delivery",
  unavailable: "https://shop.example/problems/area-unavailable",
} as const;
