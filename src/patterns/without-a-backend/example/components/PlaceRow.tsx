import type { CSSProperties } from "react";
import type { ScoredDay } from "../core/score";

export type Pending = "loading" | "offline" | "failed" | null;

interface PlaceRowProps {
  readonly name: string;
  readonly distanceKm: number | null;
  readonly best: ScoredDay | null;
  readonly versusHome: number | null;
  readonly lastYear: number | undefined;
  readonly pending: Pending;
}

const WEEKDAY = new Intl.DateTimeFormat("en", { weekday: "short" });
const PENDING_TEXT: Record<Exclude<Pending, null>, string> = { loading: "Loading", offline: "Offline", failed: "No forecast" };

function weekday(date: string): string {
  return WEEKDAY.format(new Date(`${date}T12:00:00`));
}

function signed(n: number): string {
  return n > 0 ? `+${n}` : String(n);
}

export function PlaceRow({ name, distanceKm, best, versusHome, lastYear, pending }: PlaceRowProps) {
  const style = { "--score": best ? best.score / 100 : 0 } as CSSProperties;
  return (
    <li className="place" data-ready={best ? "" : undefined}>
      <span className="place-name">{name}</span>
      <span className="place-km">{distanceKm === null ? "Home" : `${distanceKm} km`}</span>
      {best ? (
        <span className="place-score" style={style}>
          <span className="place-bar" aria-hidden="true" />
          <strong>{best.score}</strong>
          <span className="place-day">{weekday(best.date)}</span>
        </span>
      ) : (
        <span className="place-score is-pending">{pending ? PENDING_TEXT[pending] : ""}</span>
      )}
      <span className="place-vs">{versusHome === null ? "" : signed(versusHome)}</span>
      <span className="place-last">{lastYear === undefined ? "" : `${lastYear} h`}</span>
    </li>
  );
}
