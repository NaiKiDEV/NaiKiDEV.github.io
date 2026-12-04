export type Levels = Record<string, number>;

export type Reservation =
  | { ok: true; left: number }
  | { ok: false; left: 0 };

export interface StockApi {
  levels(): Promise<Levels>;
  reserve(productId: string): Promise<Reservation>;
}

export const stockApi: StockApi = {
  async levels() {
    const res = await fetch("/api/stock");
    if (!res.ok) throw new Error(`Stock answered ${res.status}`);
    return (await res.json()) as Levels;
  },
  async reserve(productId) {
    const res = await fetch("/api/stock/reservations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ productId }),
    });
    if (res.status === 409) return { ok: false, left: 0 };
    if (!res.ok) throw new Error(`Reserve answered ${res.status}`);
    const { left } = (await res.json()) as { left: number };
    return { ok: true, left };
  },
};
