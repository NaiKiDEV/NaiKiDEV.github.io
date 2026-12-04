import { command, createStore, event } from "../kernel/store";
import type { Levels, StockApi } from "../services/stock-api";

export interface StockState {
  readonly left: Readonly<Levels>;
  readonly holding: string | null;
}

export const loadStock = command("loadStock");
export const reserve = command<string>("reserve");

export const reserved = event<{ productId: string; left: number }>(
  "reserved",
);
export const soldOut = event<{ productId: string }>("soldOut");

export function createStock(api: StockApi) {
  return createStore<StockState>({ left: {}, holding: null })
    .addCommandHandler(loadStock, async (ctx) => {
      ctx.setState({ ...ctx.state, left: await api.levels() });
    })
    .addCommandHandler(reserve, async (ctx, productId) => {
      ctx.setState({ ...ctx.state, holding: productId });
      try {
        const { ok, left } = await api.reserve(productId);
        const levels = { ...ctx.state.left, [productId]: left };
        ctx.setState({ left: levels, holding: null });
        if (ok) ctx.emit(reserved, { productId, left });
        else ctx.emit(soldOut, { productId });
      } catch (error) {
        ctx.setState({ ...ctx.state, holding: null });
        throw error;
      }
    })
    .addEventHandler(soldOut, (ctx) => {
      ctx.queue(loadStock);
    });
}
