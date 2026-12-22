export interface Spot {
  x: number;
  y: number;
  span: number;
}

export interface Arrival {
  slug: string;
  piece: string;
  spot: Spot;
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

export function takeArrival(slug: string): Arrival | null {
  const { arrival } = document.documentElement.dataset;
  if (!arrival) return null;
  try {
    const found = JSON.parse(arrival) as Arrival;
    return found.slug === slug ? found : null;
  } catch {
    return null;
  }
}

export function reveal(): void {
  document.documentElement.classList.remove("arriving");
}
