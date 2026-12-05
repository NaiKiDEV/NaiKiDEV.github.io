import type { Booking, Day, Room } from "./api";

export const DAILY_HOURS = 2;

export function hoursUsed(day: Day): number {
  return day.bookings.filter((b) => b.mine).length;
}

export function whyNot(day: Day, room: Room, hour: number): string | null {
  const at = (h: number) => day.bookings.find((b) => b.roomId === room.id && b.hour === h);
  const booking = at(hour);
  if (booking?.mine) return "That one's yours.";
  if (booking) return `${room.name} at ${hour}:00 is taken.`;
  if (hour <= day.hour) return `${hour}:00 has already started.`;
  if (hoursUsed(day) >= DAILY_HOURS) return `You've used your ${DAILY_HOURS} hours for today.`;
  if (room.kind === "focus" && (at(hour - 1)?.mine || at(hour + 1)?.mine)) {
    return `${room.name} is an hour at a time.`;
  }
  return null;
}

export function canCancel(day: Day, booking: Booking): boolean {
  return booking.mine && booking.hour > day.hour;
}
