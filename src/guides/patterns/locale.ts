import { ORDER } from "../kit/example.ts";

export interface LocaleText {
  readonly id: string;
  readonly label: string;
  readonly order: string;
  readonly show: string;
  readonly performance: string;
  readonly seats: string;
  readonly total: string;
  readonly ordered: string;
}

export const LOCALES: readonly LocaleText[] = [
  { id: "en-GB", label: "English (UK)", order: "Order", show: "The Seagull, Main hall", performance: "Performance", seats: "Seats", total: "Total", ordered: "Ordered" },
  { id: "en-US", label: "English (US)", order: "Order", show: "The Seagull, Main hall", performance: "Performance", seats: "Seats", total: "Total", ordered: "Ordered" },
  { id: "de-DE", label: "German", order: "Bestellung", show: "Die Möwe, Großer Saal", performance: "Vorstellung", seats: "Plätze", total: "Gesamt", ordered: "Bestellt" },
  { id: "fr-FR", label: "French", order: "Commande", show: "La Mouette, Grande salle", performance: "Représentation", seats: "Places", total: "Total", ordered: "Commandée" },
  { id: "ja-JP", label: "Japanese", order: "注文", show: "かもめ、大ホール", performance: "公演日時", seats: "座席", total: "合計", ordered: "注文日時" },
];

export const ZONES: readonly { id: string; label: string }[] = [
  { id: "Europe/Berlin", label: "Berlin" },
  { id: "America/New_York", label: "New York" },
  { id: "Asia/Tokyo", label: "Tokyo" },
];

export const START = { locale: "en-GB", zone: "Europe/Berlin" } as const;

const VENUE_ZONE = "Europe/Berlin";
const PERFORMANCE = "2026-12-18T18:30:00Z";
const ORDERED = "2026-12-12T13:05:00Z";
const CURRENCY = "EUR";
const TOTAL_CENTS = 9000;
const SEATS = ORDER.seats.map((s) => s.seat);

export const STORED: readonly { part: string; name: string; stored: string; rule: string }[] = [
  { part: "l-performance", name: "Performance", stored: `${PERFORMANCE}, venue in ${VENUE_ZONE}`, rule: "Weekday, date and time in the venue's time zone" },
  { part: "l-seats", name: "Seats", stored: SEATS.join(", "), rule: "A list in the reader's language" },
  { part: "l-total", name: "Total", stored: `${TOTAL_CENTS} cents, ${CURRENCY}`, rule: "The amount in the price's currency" },
  { part: "l-ordered", name: "Ordered", stored: ORDERED, rule: "Date and time in the reader's time zone, with the zone" },
];

export interface Rendered {
  readonly lang: string;
  readonly title: string;
  readonly show: string;
  readonly labels: { readonly performance: string; readonly seats: string; readonly total: string; readonly ordered: string };
  readonly performance: string;
  readonly seats: string;
  readonly total: string;
  readonly ordered: string;
}

export function render(localeId: string, zone: string): Rendered {
  const text = LOCALES.find((l) => l.id === localeId) ?? LOCALES[0];
  const locale = text.id;
  return {
    lang: locale,
    title: `${text.order} ${ORDER.id}`,
    show: text.show,
    labels: { performance: text.performance, seats: text.seats, total: text.total, ordered: text.ordered },
    performance: new Intl.DateTimeFormat(locale, { dateStyle: "full", timeStyle: "short", timeZone: VENUE_ZONE }).format(new Date(PERFORMANCE)),
    seats: new Intl.ListFormat(locale, { type: "conjunction" }).format(SEATS),
    total: new Intl.NumberFormat(locale, { style: "currency", currency: CURRENCY }).format(TOTAL_CENTS / 100),
    ordered: new Intl.DateTimeFormat(locale, {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone: zone,
      timeZoneName: "short",
    }).format(new Date(ORDERED)),
  };
}
