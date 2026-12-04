import { command, createStore } from "../kernel/store";

export interface Notice {
  readonly id: number;
  readonly text: string;
}

export interface NoticesState {
  readonly list: readonly Notice[];
  readonly next: number;
}

export const show = command<string>("show");
export const dismiss = command<number>("dismiss");

export function createNotices() {
  return createStore<NoticesState>({ list: [], next: 1 })
    .addCommandHandler(show, (ctx, text) => {
      const { list, next } = ctx.state;
      ctx.setState({ list: [...list, { id: next, text }], next: next + 1 });
    })
    .addCommandHandler(dismiss, (ctx, id) => {
      const list = ctx.state.list.filter((n) => n.id !== id);
      ctx.setState({ ...ctx.state, list });
    });
}
