export type CategoryId =
  | "architecture"
  | "domain"
  | "data"
  | "caching"
  | "messaging"
  | "reliability"
  | "concurrency"
  | "networking"
  | "security"
  | "languages"
  | "frontend"
  | "testing"
  | "delivery"
  | "games"
  | "llm";

export interface Category {
  id: CategoryId;
  title: string;
}

export interface Term {
  id: string;
  term: string;
  full?: string;
  aka?: readonly string[];
  text: string;
  see?: readonly string[];
  pages?: readonly string[];
}
