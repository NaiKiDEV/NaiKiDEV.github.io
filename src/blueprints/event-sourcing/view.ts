import type { Part, Row, RowsPart, View } from "../kit/types";
import { calendar } from "./calendar";
import { SEAT, SNAPSHOT_EVERY, UPCOMING, type Raw } from "./model";
import { readings } from "./readings";
import { streams } from "./streams";
import { tail, tape } from "./tape";
import { WORDS, fmt, fromRows, hasProjection, type World } from "./world";

function requests(w: World): RowsPart {
  const rows: Row[] = w.requests.map((r) => ({ key: r.key, cells: [r.who, r.read, r.version === null ? "" : String(r.version), r.append], tone: r.tone || undefined }));
  return { kind: "rows", id: "requests", columns: [{ w: 58, label: "Request" }, { w: 40, label: "Read", end: true }, { w: 52, label: "Version", end: true }, { w: 92, label: "Append", end: true }], rows, max: 3 };
}

const price = (raw: Raw): string => (raw.type !== "SeatSold" ? "" : raw.schema === 1 ? String(raw.price) : `${raw.price.amount} ${raw.price.currency}`);

function converted(w: World): RowsPart {
  const { scan } = w;
  const shown = scan?.shown ?? null;
  const changed = shown?.raw.type === "SeatSold" && shown.raw.schema === 1;
  const read = shown?.event.type === "SeatSold" ? `${shown.event.price.amount} ${shown.event.price.currency}` : "";
  return {
    kind: "rows",
    id: "converted",
    columns: [{ w: 76 }, { w: 66 }, { w: 100, end: true }],
    rows: [
      { key: "stored", cells: ["stored", shown?.raw.date ?? "", shown ? `price ${price(shown.raw)}` : ""], tone: changed ? "muted" : undefined },
      { key: "read", cells: ["read as", shown?.raw.date ?? "", read ? `price ${read}` : ""], tone: "read" },
      { key: "count", cells: ["converted", "", scan ? `${scan.converted} of ${scan.sales} sales` : ""] },
    ],
    max: 3,
  };
}

function nightRows(w: World, lines: number): RowsPart {
  const rows: Row[] = UPCOMING.slice(0, lines).map((date) => {
    const row = w.rows!.get(SEAT, date);
    const asked = w.rowRead && date === w.date;
    return {
      key: date,
      cells: [date, row.status, row.order === null ? "-" : `order ${row.order}`, date === w.byHand ? "by hand" : "", `v${row.version}`],
      tone: date === w.changed ? "write" : asked ? "read" : row.status === "sold" ? undefined : "muted",
    };
  });
  return { kind: "rows", id: "rows", columns: [{ w: 58, label: "Night" }, { w: 46, label: "Status" }, { w: 84, label: "Order" }, { w: 74 }, { w: 50, label: "Version", end: true }], rows, max: lines, keep: "first" };
}

function changes(w: World, lines: number): RowsPart {
  const stored = w.log.read(SEAT, w.log.version(SEAT) - lines - 1);
  const known = w.byHand === null ? -1 : w.log.read(SEAT).filter((s) => s.raw.date === w.byHand).at(-1)!.version;
  const rows: Row[] = stored.map((s) => ({
    key: String(s.version),
    cells: [String(s.version), s.raw.date, WORDS[s.raw.type], s.raw.type === "SeatSold" || s.raw.type === "SeatRefunded" ? `order ${s.raw.order}` : ""],
    tone: s.version === known ? "fail" : s.version > w.before ? "write" : s.raw.type === "SeatSold" ? undefined : "muted",
  }));
  const columns = [{ w: 60, label: "Version" }, { w: 80, label: "Night" }, { w: 92, label: "Change" }, { w: 80, end: true }];
  return lines === 1 ? { kind: "rows", id: "latest", columns: columns.map(({ w, end }) => ({ w, end })), rows, max: 1 } : { kind: "rows", id: "changes", columns, rows, max: lines };
}

function projections(w: World): RowsPart {
  const end = w.log.position;
  const row = (key: string, name: string, at: number, tone?: Row["tone"]): Row => ({ key, cells: [name, fmt(at), at === end ? "caught up" : `${fmt(end - at)} behind`], tone: at === end ? tone : "event" });
  const rows = [row("map", w.mapped.name, w.mapped.at), row("refunds", w.refunded.name, w.refunded.at)];
  if (w.next) rows.splice(1, 0, row("next", "New seat map", w.next.at, "event"));
  return { kind: "rows", id: "projections", columns: [{ w: 100, label: "Projection" }, { w: 86, label: "Position", end: true }, { w: 128, end: true }], rows, max: 3 };
}

export function view(w: World): View {
  const v = w.variant;
  const parts: Record<string, readonly Part[]> = { repo: [w.scan ? converted(w) : requests(w)] };
  if (fromRows(v)) {
    const tall = v === "audit";
    parts.state = [calendar(w.nights(), w.date, tall ? 84 : 62, { title: "B7, every night of the season" }), nightRows(w, tall ? 11 : 3)];
    parts.db = tall ? [tape(w, 86, 5), changes(w, 10)] : [streams(w, 26), tape(w, 56, 5), changes(w, 1)];
  } else {
    parts.seat = [calendar(w.nights(), w.date, 61, { days: true })];
    parts.db = [streams(w, 28), tape(w, 60, 3), tail(w, v === "sourced" ? 3 : 1)];
  }
  if (v === "snapshots") {
    parts.snap = w.snap ? [calendar(w.saved(), null, 62), { kind: "line", id: "at", text: "version", value: String(w.snap.version), tone: "event" }, { kind: "line", id: "every", text: "taken every", value: `${SNAPSHOT_EVERY} events` }] : [{ kind: "line", id: "none", text: "no snapshot", tone: "fail" }];
  }
  if (!hasProjection(v)) return parts;
  parts.projector = [projections(w)];
  parts.readdb = [readings(w, 49)];
  return parts;
}
