export interface Spot {
  x: number;
  y: number;
  span: number;
}

export interface Arrival {
  slug: string;
  piece: string;
  spot: Spot;
  direction?: [number, number, number];
}

const KEY = "scene:arrival";

export function announceArrival(arrival: Arrival): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...arrival, at: Date.now() }));
  } catch {
    return;
  }
}

export function forgetArrival(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    return;
  }
}

function parse(text: string | null | undefined): Arrival | null {
  if (!text) return null;
  try {
    return JSON.parse(text) as Arrival;
  } catch {
    return null;
  }
}

export function takeArrival(): Arrival | null {
  return parse(document.documentElement.dataset.arrival);
}

export function storedArrival(): Arrival | null {
  try {
    return parse(sessionStorage.getItem(KEY));
  } catch {
    return null;
  }
}

export function reveal(): void {
  document.documentElement.classList.remove("arriving");
  delete document.documentElement.dataset.arrival;
}
