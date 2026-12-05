import { useState } from "react";
import { cancelBooking, useDay } from "./bookings";
import { canCancel } from "./rules";

export function MyBookings() {
  const day = useDay();
  const [message, setMessage] = useState("");

  const drop = async (id: string) => {
    setMessage("");
    try {
      await cancelBooking(id);
    } catch {
      setMessage("Couldn't cancel that.");
    }
  };

  if (!day) return <p className="loading">Loading</p>;

  const mine = day.bookings.filter((b) => b.mine).sort((a, b) => a.hour - b.hour);

  return (
    <>
      <ul className="mine">
        {mine.map((booking) => (
          <li key={booking.id}>
            <span className="when">{booking.hour}:00</span>
            <span className="where">{day.rooms.find((r) => r.id === booking.roomId)?.name}</span>
            <button className="cancel" disabled={!canCancel(day, booking)} onClick={() => drop(booking.id)}>
              {canCancel(day, booking) ? "Cancel" : "Started"}
            </button>
          </li>
        ))}
      </ul>
      <p className="status">{mine.length === 0 ? "Nothing booked today." : message}</p>
    </>
  );
}
