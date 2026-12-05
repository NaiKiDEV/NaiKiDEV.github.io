import { useState } from "react";
import { Conflict, type Room } from "./api";
import { isSaving, useBook, useDay } from "./queries";
import { whyNot } from "./rules";

const HOURS = [9, 10, 11, 12, 13, 14, 15, 16];

export function Rooms() {
  const { data: day } = useDay();
  const book = useBook();
  const [message, setMessage] = useState("");

  const choose = (room: Room, hour: number) => {
    setMessage("");
    book.mutate(
      { roomId: room.id, hour },
      {
        onError: (error) =>
          setMessage(error instanceof Conflict ? `${room.name} at ${hour}:00 was just taken.` : "Couldn't book that."),
      },
    );
  };

  if (!day) return <p className="loading">Loading</p>;

  return (
    <>
      <table className="grid">
        <thead>
          <tr>
            <th />
            {HOURS.map((hour) => (
              <th key={hour}>{hour}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {day.rooms.map((room) => (
            <tr key={room.id}>
              <th>{room.name}</th>
              {HOURS.map((hour) => {
                const booking = day.bookings.find((b) => b.roomId === room.id && b.hour === hour);
                const reason = whyNot(day, room, hour);
                const state = booking ? (booking.mine ? "mine" : "taken") : reason ? "blocked" : "free";
                return (
                  <td key={hour}>
                    <button
                      className="slot"
                      data-state={state}
                      aria-disabled={state !== "free"}
                      aria-busy={booking && isSaving(booking)}
                      aria-label={`${room.name} ${hour}:00 ${state}`}
                      onClick={() => (reason ? setMessage(reason) : choose(room, hour))}
                    />
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="status">{message}</p>
    </>
  );
}
