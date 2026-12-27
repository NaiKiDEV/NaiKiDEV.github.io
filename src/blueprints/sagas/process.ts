import { HOLD_SECONDS } from "./model";

export type MessageType =
  | "order placed"
  | "payment captured"
  | "payment declined"
  | "tickets issued"
  | "deadline"
  | "payment refunded";

export interface Message {
  id: number;
  type: MessageType;
  order: number;
  seats?: readonly string[];
}

export type Step = "paying" | "issuing" | "done" | "cancelled" | "refunding" | "closed";

export interface ProcessRow {
  order: number;
  step: Step;
  seats: readonly string[];
  due: number;
  payment: "pending" | "captured" | "declined" | "refunded";
  handled: Pick<Message, "id" | "type">[];
  version: number;
}

export type CommandType = "charge" | "issue tickets" | "confirm order" | "cancel order" | "refund";

export interface Command {
  type: CommandType;
  order: number;
  seats?: readonly string[];
}

export type Outcome = "started" | "moved" | "ignored" | "duplicate";

export interface Decision {
  outcome: Outcome;
  row: ProcessRow | undefined;
  commands: Command[];
}

export function decide(current: ProcessRow | undefined, msg: Message, now: number): Decision {
  if (current?.handled.some((h) => h.id === msg.id)) return { outcome: "duplicate", row: current, commands: [] };
  const seen = { id: msg.id, type: msg.type };
  if (!current) {
    if (msg.type !== "order placed" || !msg.seats) return { outcome: "ignored", row: undefined, commands: [] };
    const row: ProcessRow = { order: msg.order, step: "paying", seats: msg.seats, due: now + HOLD_SECONDS, payment: "pending", handled: [seen], version: 1 };
    return { outcome: "started", row, commands: [{ type: "charge", order: msg.order }] };
  }
  const row: ProcessRow = { ...current, handled: [...current.handled, seen], version: current.version + 1 };
  const moved = (patch: Partial<ProcessRow>, commands: Command[]): Decision => ({ outcome: "moved", row: { ...row, ...patch }, commands });
  const ignored: Decision = { outcome: "ignored", row, commands: [] };

  switch (msg.type) {
    case "payment captured":
      if (row.step === "paying") return moved({ step: "issuing", payment: "captured" }, [{ type: "issue tickets", order: row.order, seats: row.seats }]);
      if (row.step === "cancelled") return moved({ step: "refunding", payment: "captured" }, [{ type: "refund", order: row.order }]);
      return ignored;
    case "payment declined":
      if (row.step === "paying") return moved({ step: "cancelled", payment: "declined" }, [{ type: "cancel order", order: row.order }]);
      if (row.step === "cancelled") return moved({ step: "closed", payment: "declined" }, []);
      return ignored;
    case "deadline":
      if (row.step === "paying" && now >= row.due) return moved({ step: "cancelled" }, [{ type: "cancel order", order: row.order }]);
      return ignored;
    case "tickets issued":
      if (row.step === "issuing") return moved({ step: "done" }, [{ type: "confirm order", order: row.order }]);
      return ignored;
    case "payment refunded":
      if (row.step === "refunding") return moved({ step: "closed", payment: "refunded" }, []);
      return ignored;
    default:
      return ignored;
  }
}
