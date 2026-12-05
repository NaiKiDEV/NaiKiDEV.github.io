import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { book, cancel, getDay, type Booking, type Day } from "./api";

const DAY = ["day"];

interface Slot {
  roomId: string;
  hour: number;
}

export function useDay() {
  return useQuery({ queryKey: DAY, queryFn: getDay });
}

export function isSaving(booking: Booking): boolean {
  return booking.id.startsWith("saving-");
}

function useDayMutation<T>(send: (input: T) => Promise<void>, guess: (day: Day, input: T) => Day) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: send,
    onMutate: async (input: T) => {
      await client.cancelQueries({ queryKey: DAY });
      const before = client.getQueryData<Day>(DAY);
      if (before) client.setQueryData(DAY, guess(before, input));
      return { before };
    },
    onError: (_error, _input, context) => {
      if (context?.before) client.setQueryData(DAY, context.before);
    },
    onSettled: () => client.invalidateQueries({ queryKey: DAY }),
  });
}

export function useBook() {
  return useDayMutation(
    ({ roomId, hour }: Slot) => book(roomId, hour),
    (day, { roomId, hour }) => ({
      ...day,
      bookings: [...day.bookings, { id: `saving-${roomId}-${hour}`, roomId, hour, mine: true }],
    }),
  );
}

export function useCancel() {
  return useDayMutation(cancel, (day, id: string) => ({
    ...day,
    bookings: day.bookings.filter((b) => b.id !== id),
  }));
}
