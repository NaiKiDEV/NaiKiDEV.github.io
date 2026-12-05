import { useState } from "react";
import { MyBookings } from "./MyBookings";
import { Rooms } from "./Rooms";

type Screen = "rooms" | "mine";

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
      </header>
      {screen === "rooms" ? <Rooms /> : <MyBookings />}
    </div>
  );
}
