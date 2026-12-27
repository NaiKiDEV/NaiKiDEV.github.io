import type { Box } from "../kit/types";

const HEAD = 33;
const TABLE_HEAD = 15;
export const ROW = 15;

export const client: Box = { x: 0, y: 6, w: 170, h: 57 };
export const psp: Box = { x: 528, y: 6, w: 190, h: 57 };
export const api: Box = { x: 240, y: 0, w: 222, h: 69 };

export const performance: Box = { x: 8, y: 93, w: 101, h: 69 };
export const port: Box = { x: 121, y: 93, w: 101, h: 69 };
export const order: Box = { x: 8, y: 190, w: 214, h: 128 };
export const seatid: Box = { x: 8, y: 324, w: 101, h: 82 };
export const money: Box = { x: 115, y: 324, w: 107, h: 82 };
export const ticket: Box = { x: 8, y: 412, w: 214, h: 77 };
export const fee: Box = { x: 8, y: 495, w: 214, h: 77 };

export const repoWide: Box = { x: 240, y: 93, w: 478, h: 100 };
export const repo: Box = { x: 240, y: 93, w: 222, h: 100 };
export const mapping: Box = { x: 486, y: 93, w: 232, h: 100 };

const BELOW = 213;
const END = 583;
export const tracker: Box = { x: 240, y: BELOW, w: 222, h: END - BELOW };
export const mapper: Box = { x: 240, y: BELOW, w: 74, h: END - BELOW };
export const rows: Box = { x: 332, y: BELOW, w: 130, h: END - BELOW };
export const serializer: Box = { x: 240, y: BELOW, w: 104, h: END - BELOW };

export const orders: Box = { x: 486, y: BELOW, w: 232, h: 138 };
export const tickets: Box = { x: 486, y: 391, w: 232, h: 84 };
export const fees: Box = { x: 486, y: 483, w: 232, h: 100 };
export const documents: Box = { x: 368, y: BELOW, w: 350, h: END - BELOW };

const lines = (from: number, pitch: number, count: number): number[] => Array.from({ length: count }, (_, i) => from + i * pitch);

export const ORDER_PITCH = 15;
export const CHILD_PITCH = 19;
export const COLUMN_PITCH = 16;

export const orderY = lines(order.y + HEAD + ORDER_PITCH / 2, ORDER_PITCH, 6);
export const ticketY = lines(ticket.y + HEAD + CHILD_PITCH / 2, CHILD_PITCH, 2);
export const feeY = lines(fee.y + HEAD + CHILD_PITCH / 2, CHILD_PITCH, 2);

export const columnY = lines(orders.y + HEAD + COLUMN_PITCH / 2, COLUMN_PITCH, 6);
export const ticketsHeadY = tickets.y + HEAD + TABLE_HEAD / 2;
export const ticketRowY = lines(ticketsHeadY + ROW, ROW, 2);
export const feesHeadY = fees.y + HEAD + TABLE_HEAD / 2;
export const feeRowY = lines(feesHeadY + ROW, ROW, 3);

export const inside = (box: Box): number => box.y + HEAD;
