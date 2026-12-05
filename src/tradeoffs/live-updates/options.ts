import type { OptionId } from "./model/run.ts";

export interface OptionInfo {
  readonly id: OptionId;
  readonly name: string;
  readonly file: string;
}

export const OPTIONS: readonly OptionInfo[] = [
  { id: "short", name: "Short polling", file: "short-poll.ts" },
  { id: "long", name: "Long polling", file: "long-poll.ts" },
  { id: "sse", name: "Server-Sent Events", file: "server-sent.ts" },
  { id: "ws", name: "WebSocket", file: "socket.ts" },
];
