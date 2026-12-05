export interface Item {
  id: string;
  name: string;
}

export async function load(id: string, signal?: AbortSignal): Promise<Item | undefined> {
  const timeout = AbortSignal.timeout(5_000);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  try {
    const res = await fetch(`/api/items/${id}`, { signal: combined });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as Item;
  } catch (error) {
    if (signal?.aborted) return undefined;
    throw error;
  }
}
