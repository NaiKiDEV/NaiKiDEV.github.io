import { useEffect, useSyncExternalStore } from "react";
import { book, cancel, getDay, type Day } from "./api";

let day: Day | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

async function reload(): Promise<void> {
  day = await getDay();
  for (const listener of listeners) listener();
}

export async function bookHour(roomId: string, hour: number): Promise<void> {
  try {
    await book(roomId, hour);
  } finally {
    await reload();
  }
}

export async function cancelBooking(id: string): Promise<void> {
  try {
    await cancel(id);
  } finally {
    await reload();
  }
}

export function useDay(): Day | null {
  useEffect(() => {
    void reload();
  }, []);
  return useSyncExternalStore(subscribe, () => day);
}
