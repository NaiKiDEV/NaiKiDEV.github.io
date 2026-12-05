export interface Room {
  id: string;
  name: string;
  kind: "meeting" | "focus";
}

export interface Booking {
  id: string;
  roomId: string;
  hour: number;
  mine: boolean;
}

export interface Day {
  hour: number;
  rooms: Room[];
  bookings: Booking[];
}

export class Conflict extends Error {}

async function send(path: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(`/api${path}`, init);
  if (res.status === 409) throw new Conflict(path);
  if (!res.ok) throw new Error(`${init?.method ?? "GET"} ${path} answered ${res.status}`);
  return res;
}

export async function getDay(): Promise<Day> {
  const res = await send("/day");
  return res.json();
}

export async function book(roomId: string, hour: number): Promise<void> {
  await send("/bookings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ roomId, hour }),
  });
}

export async function cancel(id: string): Promise<void> {
  await send(`/bookings/${id}`, { method: "DELETE" });
}
