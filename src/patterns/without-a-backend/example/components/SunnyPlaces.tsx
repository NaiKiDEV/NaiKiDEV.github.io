import { useState } from "react";
import { HOMES } from "../core/places";
import { useLastYearSunshine } from "../hooks/use-last-year";
import { useSunnyPlaces } from "../hooks/use-sunny-places";
import { PlaceRow, type Pending } from "./PlaceRow";

export function SunnyPlaces() {
  const [home, setHome] = useState(HOMES[0]!);
  const sunny = useSunnyPlaces(home);
  const lastYear = useLastYearSunshine(home, sunny.candidates);
  const pending: Pending = sunny.isOffline ? "offline" : sunny.isLoading ? "loading" : sunny.failed ? "failed" : null;

  return (
    <section className="sunny" aria-label="Sunny places">
      <div className="homes" role="group" aria-label="Home">
        {HOMES.map((h) => (
          <button key={h.id} type="button" data-home={h.id} aria-pressed={h.id === home.id} onClick={() => setHome(h)}>
            {h.name}
          </button>
        ))}
      </div>
      <div className="places-head" aria-hidden="true">
        <span>Place</span>
        <span>Sun score</span>
        <span>vs home</span>
        <span>Last year</span>
      </div>
      <ol className="places">
        <PlaceRow name={home.name} distanceKm={null} best={sunny.home} versusHome={null} lastYear={lastYear.get(home.id)} pending={pending} />
        {sunny.places.map((p) => (
          <PlaceRow key={p.place.id} name={p.place.name} distanceKm={p.distanceKm} best={p.best} versusHome={p.versusHome} lastYear={lastYear.get(p.place.id)} pending={pending} />
        ))}
      </ol>
    </section>
  );
}
