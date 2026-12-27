import type { Cell, CellTone, Part, View } from "../kit/types";
import { ledger } from "./ledger";
import { AMOUNT, ORDER, SEATS, clock, duration, type PaymentStatus } from "./model";
import type { ProcessRow } from "./process";
import { rules } from "./rules";
import { track, type TrackState, type TrackStep } from "./track";
import { votes } from "./votes";
import { ChoreoWorld, ManagedWorld, OneWorld, type Context, type SagaWorld, type StepState } from "./world";

const cells = (id: string, title: string, count: string, list: readonly Cell[], w: number): Part => ({ kind: "cells", id, title, count, cells: list, size: { w, h: 18 }, gap: 5 });

function seats(w: SagaWorld): Part {
  const order = w.sales.orders.get(ORDER);
  const locked = w instanceof OneWorld && w.locked;
  const state = locked ? "locked" : w.sales.seat(SEATS[0]!);
  const looks: Readonly<Record<string, Pick<Cell, "fill" | "tone">>> = { free: { fill: "empty", tone: "muted" }, locked: { fill: "dash", tone: "write" }, held: { fill: "empty", tone: "write" }, sold: { fill: "full", tone: "write" } };
  return cells("seats", "seats", state === "held" ? `held until ${clock(order!.holdUntil)}` : state, SEATS.map((seat) => ({ key: seat, text: seat, ...looks[state]! })), 32);
}

const PAID: Readonly<Record<PaymentStatus, Pick<Cell, "fill" | "tone">>> = {
  charging: { fill: "dash", tone: "write" },
  unknown: { fill: "dash", tone: "fail" },
  captured: { fill: "full", tone: "write" },
  declined: { fill: "empty", tone: "fail" },
  refunded: { fill: "empty", tone: "read" },
};

function payment(w: SagaWorld): Part {
  const open = w instanceof OneWorld && w.ledger.payments.some((r) => r.state === "open");
  const status = w.payments.records.get(ORDER)?.status;
  const look = status ? PAID[status] : { fill: open ? ("dash" as const) : ("empty" as const), tone: open ? ("write" as const) : ("muted" as const) };
  return cells("payment", "payment", status ?? (open ? "not committed" : "none"), [{ key: "amount", text: status || open ? AMOUNT : "no row", ...look }], 74);
}

function tickets(w: SagaWorld): Part {
  const issued = w.entry.tickets.get(ORDER);
  const waiting = w.entry.waiting.get(ORDER);
  const open = w instanceof OneWorld && w.votes.has("entry") && w.ledger.entry.some((r) => r.state === "open");
  const count = issued ? "issued" : waiting ? "waiting for payment" : open ? "not committed" : "none";
  const list = issued ?? waiting ?? (open ? SEATS : []);
  const fill = issued ? "full" : "dash";
  return cells("tickets", "tickets", count, list.length ? list.map((s) => ({ key: s, text: `${ORDER}-${s}`, fill, tone: waiting ? "event" : "write" })) : [{ key: "none", text: "no tickets", fill: "empty", tone: "muted" }], 62 + (list.length ? 0 : 12));
}

function contexts(w: SagaWorld): Record<Context, Part[]> {
  const one = w instanceof OneWorld;
  const slots: Readonly<Record<Context, number>> = one ? { sales: 2, payments: 2, entry: 2 } : w instanceof ChoreoWorld ? { sales: 4, payments: 5, entry: 5 } : { sales: 4, payments: 4, entry: 4 };
  const table = (c: Context): Part => ledger({ title: one ? "in this transaction" : "local transactions", rows: w.ledger[c].map((r) => ({ ...r })), slots: slots[c] });
  const next = (c: Context): Part[] => (w instanceof ChoreoWorld ? [rules(c, w.fired)] : []);
  const long = w.lockMs > 1000;
  const lock: Part = { kind: "line", id: "lock", text: "seat rows locked", value: w.lockMs ? duration(w.lockMs) : "no", tone: long ? "fail" : w.lockMs ? "strong" : "muted" };
  return {
    sales: [seats(w), ...next("sales"), table("sales"), lock],
    payments: [payment(w), ...next("payments"), table("payments")],
    entry: [tickets(w), ...next("entry"), table("entry")],
  };
}

function handler(w: OneWorld): TrackState {
  const notes: Readonly<Record<StepState, string>> = { later: "", sent: "waiting", done: "not committed", failed: "failed", undone: "rolled back" };
  const names = { hold: "hold seats", charge: "charge card", issue: "issue tickets", commit: "commit all" } as const;
  const committed = w.steps.commit === "done";
  return {
    turn: null,
    steps: Object.entries(names).map(([key, text]): TrackStep => {
      const state = w.steps[key as keyof typeof names];
      return { key, text, state, note: committed ? "committed" : key === "charge" && state === "failed" ? (w.provider.answers ? "declined" : "no answer") : notes[state] };
    }),
  };
}

const step = (key: string, text: string, state: StepState, note: string, undo?: TrackStep["undo"]): TrackStep => ({ key, text, state, note, undo });

function steps(row: ProcessRow | undefined): TrackState {
  if (!row) {
    return {
      turn: null,
      steps: [
        step("hold", "hold seats", "later", "", { text: "cancel order", note: "", state: "none" }),
        step("charge", "charge card", "later", "", { text: "refund", note: "", state: "none" }),
        step("issue", "issue tickets", "later", ""),
        step("confirm", "confirm order", "later", ""),
      ],
    };
  }
  const running = row.step === "paying" || row.step === "issuing";
  const back = row.step === "cancelled" || row.step === "refunding" || row.step === "closed";
  const charge: readonly [StepState, string] = row.payment === "declined" ? ["failed", "declined"] : row.payment !== "pending" ? ["done", "captured"] : ["sent", back ? "no answer" : "waiting"];
  const issue: readonly [StepState, string] = row.step === "issuing" ? ["sent", "waiting"] : row.step === "done" ? ["done", "issued"] : ["later", back ? "not sent" : ""];
  const refund = row.payment === "refunded" ? "done" : row.step === "refunding" ? "sent" : row.step === "issuing" ? "ready" : "none";
  return {
    turn: back ? 1 : null,
    steps: [
      step("hold", "hold seats", "done", "held", { text: "cancel order", note: back ? "sent" : running ? "can be undone" : "", state: back ? "done" : running ? "ready" : "none" }),
      step("charge", "charge card", ...charge, { text: "refund", note: { done: "refunded", sent: "sent", ready: "can be undone", none: !back ? "" : row.payment === "declined" ? "nothing to undo" : "if charged later" }[refund], state: refund }),
      step("issue", "issue tickets", ...issue),
      step("confirm", "confirm order", row.step === "done" ? "done" : "later", row.step === "done" ? "sent" : back ? "not sent" : ""),
    ],
  };
}

function process(w: ManagedWorld): Part[] {
  const { row, last } = w;
  const pair = (key: string, value: string, tone: CellTone = "strong"): { key: string; cells: string[]; tone: CellTone } => ({ key, cells: [key, value], tone: row ? tone : "muted" });
  return [
    {
      kind: "rows",
      id: "row",
      columns: [{ w: 60 }, { w: 90, end: true }],
      rows: [pair("order", row ? String(row.order) : "none"), pair("step", row?.step ?? ""), pair("payment", row?.payment ?? ""), pair("seats", row?.seats.join(", ") ?? ""), pair("due", row ? clock(row.due) : ""), pair("version", row ? String(row.version) : "")],
      max: 6,
    },
    {
      kind: "rows",
      id: "handled",
      title: "handled messages",
      columns: [{ w: 18 }, { w: 132 }],
      rows: (row?.handled ?? []).map((h) => ({ key: String(h.id), cells: [String(h.id), h.type], tone: h.id === last?.id ? (last.outcome === "duplicate" ? "read" : "event") : "muted" })),
      max: 4,
    },
  ];
}

export function view(w: SagaWorld): View {
  const parts: Record<string, readonly Part[]> = { ...contexts(w) };
  if (w instanceof OneWorld) {
    parts.pm = [track(handler(w))];
    parts.coordinator = [votes({ votes: (["sales", "payments", "entry"] as const).map((key) => ({ key, name: { sales: "Sales database", payments: "Payments database", entry: "Entry database" }[key], vote: w.votes.get(key) ?? "none" })) })];
  }
  if (w instanceof ManagedWorld) {
    parts.pm = [track(steps(w.row))];
    parts["pm-db"] = process(w);
  }
  return parts;
}
