import { useEffect, useState } from "react";

interface Room {
  id: string;
  name: string;
}

interface Booking {
  id: string;
  roomId: string;
  hour: number;
  mine: boolean;
}

interface Day {
  rooms: Room[];
  bookings: Booking[];
}

const HOURS = [9, 10, 11, 12, 13, 14, 15, 16];

export function Rooms() {
  const [day, setDay] = useState<Day | null>(null);
  const [message, setMessage] = useState("");

  const load = async () => {
    const res = await fetch("/api/day");
    setDay(await res.json());
  };

  useEffect(() => {
    void load();
  }, []);

  const book = async (room: Room, hour: number) => {
    setMessage("");
    const res = await fetch("/api/bookings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ roomId: room.id, hour }),
    });
    if (res.status === 409) setMessage(`${room.name} at ${hour}:00 was just taken.`);
    await load();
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
                const state = booking ? (booking.mine ? "mine" : "taken") : "free";
                return (
                  <td key={hour}>
                    <button
                      className="slot"
                      data-state={state}
                      disabled={state !== "free"}
                      aria-label={`${room.name} ${hour}:00 ${state}`}
                      onClick={() => book(room, hour)}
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
