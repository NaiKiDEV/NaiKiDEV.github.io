export interface Show {
  readonly id: number;
  readonly title: string;
  readonly hall: string;
  readonly when: string;
  readonly from: string;
  readonly soldOut?: boolean;
}

export const SHOWS: readonly Show[] = [
  { id: 12, title: "The Seagull", hall: "Main hall", when: "Fri 19:30", from: "45.00" },
  { id: 14, title: "Swan Lake", hall: "Main hall", when: "Sat 19:00", from: "60.00", soldOut: true },
  { id: 15, title: "Hamlet", hall: "Studio", when: "Sun 18:00", from: "30.00" },
];

export type SeatState = "available" | "held" | "selected" | "sold";

export const SEAT_STATES: readonly { state: SeatState; label: string }[] = [
  { state: "available", label: "Free" },
  { state: "held", label: "Held" },
  { state: "selected", label: "Yours" },
  { state: "sold", label: "Sold" },
];

export const HALL_ROWS = ["A", "B", "C", "D"] as const;

export const SEATS_PER_ROW = 8;

const TAKEN: Readonly<Record<string, SeatState>> = {
  A3: "sold",
  A4: "sold",
  A5: "sold",
  B2: "held",
  B3: "held",
  B7: "selected",
  B8: "selected",
  C4: "sold",
  C5: "sold",
  D1: "held",
  D6: "sold",
  D7: "sold",
};

export function seatState(seat: string): SeatState {
  return TAKEN[seat] ?? "available";
}

export const ORDER = {
  id: 1041,
  show: SHOWS[0],
  seats: [
    { seat: "B7", price: "45.00" },
    { seat: "B8", price: "45.00" },
  ],
  total: "90.00",
} as const;
