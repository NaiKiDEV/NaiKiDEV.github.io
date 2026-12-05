import { useState } from "react";
import { useDay } from "./bookings";
import { MyBookings } from "./MyBookings";
import { Rooms } from "./Rooms";
import { DAILY_HOURS, hoursUsed } from "./rules";

type Screen = "rooms" | "mine";

function Usage() {
  const day = useDay();
  return <p className="usage">{day ? `${hoursUsed(day)} of ${DAILY_HOURS} hours today` : ""}</p>;
}

export function App() {
  const [screen, setScreen] = useState<Screen>("rooms");

  return (
    <div className="app">
      <header className="bar">
        <nav>
          <button aria-current={screen === "rooms"} onClick={() => setScreen("rooms")}>
            Rooms
          </button>
          <button aria-current={screen === "mine"} onClick={() => setScreen("mine")}>
            My bookings
          </button>
        </nav>
        <Usage />
      </header>
      {screen === "rooms" ? <Rooms /> : <MyBookings />}
    </div>
  );
}
