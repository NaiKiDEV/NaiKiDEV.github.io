import { Money } from "./money";

export type ProviderStatus = "succeeded" | "pending" | "failed";

export interface ProviderCharge {
  id: string;
  object: "charge";
  amount: number;
  currency: string;
  status: ProviderStatus;
  amount_refunded: number;
}

export interface ProviderRefund {
  id: string;
  object: "refund";
  charge: string;
  amount: number;
  status: ProviderStatus;
}

export class PaymentProvider {
  private readonly charges = new Map<string, ProviderCharge>();
  private readonly byKey = new Map<string, string>();
  private seq = 0;

  createCharge(body: { amount: number; currency: string; idempotency_key: string }): ProviderCharge {
    const known = this.byKey.get(body.idempotency_key);
    if (known) return { ...this.charges.get(known)! };
    this.seq += 1;
    const charge: ProviderCharge = {
      id: `ch_${(0x9f20 + this.seq).toString(16)}`,
      object: "charge",
      amount: body.amount,
      currency: body.currency,
      status: body.amount > 0 ? "succeeded" : "failed",
      amount_refunded: 0,
    };
    this.charges.set(charge.id, charge);
    this.byKey.set(body.idempotency_key, charge.id);
    return { ...charge };
  }

  createRefund(body: { charge: string; amount: number }): ProviderRefund {
    const charge = this.charges.get(body.charge);
    this.seq += 1;
    const id = `re_${(0x4a10 + this.seq).toString(16)}`;
    if (!charge || charge.amount_refunded + body.amount > charge.amount) {
      return { id, object: "refund", charge: body.charge, amount: body.amount, status: "failed" };
    }
    charge.amount_refunded += body.amount;
    return { id, object: "refund", charge: body.charge, amount: body.amount, status: "succeeded" };
  }
}

export type PaymentState = "captured" | "pending" | "declined" | "refunded";

export interface Translated<Raw> {
  request: string;
  raw: Raw;
  reply: string;
  state: PaymentState;
  reference: string;
}

const CHARGE_STATES: Readonly<Record<ProviderStatus, PaymentState>> = {
  succeeded: "captured",
  pending: "pending",
  failed: "declined",
};

const REFUND_STATES: Readonly<Record<ProviderStatus, PaymentState>> = {
  succeeded: "refunded",
  pending: "pending",
  failed: "captured",
};

export class ProviderAdapter {
  constructor(private readonly provider: PaymentProvider) {}

  charge(amount: Money, key: string): Translated<ProviderCharge> {
    const body = { amount: amount.minor, currency: amount.currency.toLowerCase(), idempotency_key: key };
    const raw = this.provider.createCharge(body);
    return {
      request: `POST /v1/charges amount=${body.amount} currency=${body.currency}`,
      raw,
      reply: `{ id: "${raw.id}", status: "${raw.status}" }`,
      state: CHARGE_STATES[raw.status],
      reference: raw.id,
    };
  }

  refund(reference: string, amount: Money): Translated<ProviderRefund> {
    const body = { charge: reference, amount: amount.minor };
    const raw = this.provider.createRefund(body);
    return {
      request: `POST /v1/refunds charge=${body.charge} amount=${body.amount}`,
      raw,
      reply: `{ id: "${raw.id}", status: "${raw.status}" }`,
      state: REFUND_STATES[raw.status],
      reference,
    };
  }
}
