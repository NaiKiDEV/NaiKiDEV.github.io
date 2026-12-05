export type HomeId = "component" | "form" | "store" | "storage" | "url" | "cache" | "persisted" | "database";
export type Owner = "client" | "server";

export interface Lifetime {
  id: string;
  label: string;
}

export interface Home {
  id: HomeId;
  name: string;
  owner: Owner;
  lives: string;
  holds: string;
  tools: string;
}

export interface Step {
  ask: string;
  home: HomeId | "derive";
  answer: string;
}

export const LIFETIMES: readonly Lifetime[] = [
  { id: "mounted", label: "While a component is mounted" },
  { id: "tab", label: "While the tab is open" },
  { id: "reload", label: "Across reloads, in this browser" },
  { id: "anywhere", label: "Anywhere, through a link or an account" },
];

export const OWNERS: readonly { id: Owner; label: string }[] = [
  { id: "client", label: "The page owns it" },
  { id: "server", label: "The server owns it" },
];

export const HOMES: readonly Home[] = [
  { id: "component", name: "Component state", owner: "client", lives: "mounted", holds: "Open, closed, hovered, which row is expanded.", tools: "useState, useReducer" },
  { id: "form", name: "Form state", owner: "client", lives: "mounted", holds: "Unsaved edits, until submit.", tools: "the form library, or useState" },
  { id: "store", name: "Shared store", owner: "client", lives: "tab", holds: "Client-only state that distant parts of the screen read.", tools: "a small store on useSyncExternalStore" },
  { id: "storage", name: "Local storage", owner: "client", lives: "reload", holds: "Preferences, drafts that must survive a reload.", tools: "localStorage, IndexedDB" },
  { id: "url", name: "The URL", owner: "client", lives: "anywhere", holds: "Filters, sort, page, the open tab, the search query.", tools: "path and search params" },
  { id: "cache", name: "Server cache", owner: "server", lives: "tab", holds: "A copy of server data, with an age.", tools: "TanStack Query, SWR" },
  { id: "persisted", name: "Persisted cache", owner: "server", lives: "reload", holds: "The same copy, kept for the next visit.", tools: "a query persister on IndexedDB" },
  { id: "database", name: "The database", owner: "server", lives: "anywhere", holds: "The real thing. Everything else is a copy or a draft.", tools: "an API in front of it" },
];

export const STEPS: readonly Step[] = [
  { ask: "Can I compute it from state I already have?", home: "derive", answer: "Derive it, don't store it" },
  { ask: "Does the server own it?", home: "cache", answer: "Server cache" },
  { ask: "Should a link or the back button bring it back?", home: "url", answer: "The URL" },
  { ask: "Is it an edit nobody has saved yet?", home: "form", answer: "Form state" },
  { ask: "Do distant parts of the screen need it?", home: "store", answer: "Shared store" },
  { ask: "Must it survive a reload?", home: "storage", answer: "Local storage" },
];

export const FALLBACK: HomeId = "component";

export const MISTAKES: readonly { title: string; text: string }[] = [
  { title: "Server data copied into a store", text: "Now there are two copies, and only one of them gets refetched." },
  { title: "Filters kept in component state", text: "Reload, share a link or press back, and they're gone." },
  { title: "Totals and filtered lists stored", text: "Every write has to remember to update them too. Compute them on read." },
  { title: "Everything in one global store", text: "It turns into a second database with no owner, and every feature reaches into it." },
];
