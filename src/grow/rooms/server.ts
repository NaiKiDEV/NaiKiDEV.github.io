interface Row {
  readonly id: string;
  readonly roomId: string;
  readonly hour: number;
  readonly who: "me" | "someone";
}

const HOUR_NOW = 11;
const FIRST_HOUR = 9;
const LAST_HOUR = 16;

const ROOMS = [
  { id: "harbour", name: "Harbour", kind: "meeting" },
  { id: "loft", name: "Loft", kind: "meeting" },
  { id: "booth-1", name: "Booth 1", kind: "focus" },
  { id: "booth-2", name: "Booth 2", kind: "focus" },
] as const;

const SEED: readonly Row[] = [
  { id: "s1", roomId: "harbour", hour: 9, who: "someone" },
  { id: "s2", roomId: "harbour", hour: 10, who: "someone" },
  { id: "s3", roomId: "harbour", hour: 14, who: "someone" },
  { id: "s4", roomId: "loft", hour: 10, who: "me" },
  { id: "s5", roomId: "loft", hour: 13, who: "someone" },
  { id: "s6", roomId: "loft", hour: 16, who: "someone" },
  { id: "s7", roomId: "booth-1", hour: 12, who: "someone" },
  { id: "s8", roomId: "booth-1", hour: 15, who: "someone" },
  { id: "s9", roomId: "booth-2", hour: 9, who: "someone" },
  { id: "s10", roomId: "booth-2", hour: 11, who: "someone" },
];

let rows: readonly Row[] = SEED;
let next = 1;

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const empty = (status: number): Response => new Response(null, { status });

function day(): Response {
  return json(200, {
    hour: HOUR_NOW,
    rooms: ROOMS,
    bookings: rows.map(({ id, roomId, hour, who }) => ({ id, roomId, hour, mine: who === "me" })),
  });
}

function readSlot(body: unknown): { roomId: string; hour: number } | null {
  if (typeof body !== "string") return null;
  try {
    const value: unknown = JSON.parse(body);
    if (typeof value !== "object" || value === null) return null;
    const { roomId, hour } = value as Record<string, unknown>;
    if (typeof roomId !== "string" || !ROOMS.some((r) => r.id === roomId)) return null;
    if (typeof hour !== "number" || !Number.isInteger(hour) || hour < FIRST_HOUR || hour > LAST_HOUR) return null;
    return { roomId, hour };
  } catch {
    return null;
  }
}

function create(body: unknown): Response {
  const slot = readSlot(body);
  if (!slot) return json(400, { title: "Not a slot" });
  if (rows.some((r) => r.roomId === slot.roomId && r.hour === slot.hour)) return json(409, { title: "Taken" });
  const row: Row = { id: `b${next++}`, ...slot, who: "me" };
  rows = [...rows, row];
  return json(201, { id: row.id, roomId: row.roomId, hour: row.hour, mine: true });
}

function remove(id: string): Response {
  const row = rows.find((r) => r.id === id);
  if (!row || row.who !== "me") return empty(404);
  rows = rows.filter((r) => r.id !== id);
  return empty(204);
}

function handle(method: string, path: string, body: unknown): Response {
  if (method === "GET" && path === "/api/day") return day();
  if (method === "POST" && path === "/api/bookings") return create(body);
  const match = /^\/api\/bookings\/([\w-]+)$/.exec(path);
  if (method === "DELETE" && match?.[1]) return remove(match[1]);
  return empty(404);
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, ms));

let installed = false;
let latency = 100;

export function setLatency(ms: number): void {
  latency = ms;
}

export function resetServer(): void {
  rows = SEED;
  next = 1;
}

export function installServer(): void {
  if (installed) return;
  installed = true;
  const passThrough = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(href, window.location.href);
    if (url.origin !== window.location.origin || !url.pathname.startsWith("/api/")) return passThrough(input, init);
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    await wait(latency);
    return handle(method, url.pathname, init?.body);
  };
}
