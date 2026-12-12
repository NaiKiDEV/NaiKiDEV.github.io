import type { TopicId } from "../../data/topics";
import type { StageText } from "../kit/stages";

export const META = {
  slug: "rooms",
  topics: ["structure", "state"] as readonly TopicId[],
  stages: 5,
  title: "Growing a room booking app",
  summary: "How the structure of a React app changes as requirements arrive, from one component to a query cache, and what forces each change.",
} as const;

export const STAGES: readonly StageText[] = [
  {
    title: "One component",
    ask: "List today's rooms by the hour, and book any free hour.",
    why: [
      "There's one screen and one endpoint, so the fetch, the state and the table sit in one file that reads top to bottom. Splitting it now would mean guessing where the seams go.",
    ],
    show: ["Rooms.tsx", "App.tsx"],
  },
  {
    title: "A second screen",
    ask: "List my bookings in one place, each with a way to cancel it.",
    why: [
      "The new screen loads the same day from the same endpoint, and cancelling can fail the way booking can. For a throwaway I'd copy the fetch calls across.",
      "Moving the calls into api.ts gives the URLs, the JSON and the error handling one home, and neither screen deals with HTTP responses any more.",
    ],
    show: ["api.ts", "Rooms.tsx", "MyBookings.tsx", "App.tsx"],
    movedFrom: { "api.ts": "Rooms.tsx" },
  },
  {
    title: "Rules",
    ask: "Two hours a day per person, focus booths an hour at a time, and nothing booked or cancelled once it has started.",
    why: [
      "While the only rule was taken or free, it fit in the button's disabled prop. Now there are four, both screens need some of them, and a refused booking has to say which rule refused it.",
      "In rules.ts each rule is a plain function of the day's bookings, testable without rendering anything, and the grid asks one function why an hour can't be booked.",
    ],
    show: ["rules.ts", "Rooms.tsx", "MyBookings.tsx", "api.ts"],
  },
  {
    title: "Shared state",
    ask: "Show the hours used out of two in the header, correct the moment a booking is made or cancelled.",
    why: [
      "Each screen loading its own copy of the day was fine while only one of them was ever on screen. The header sits above both and has to see what they change.",
      "With two readers I'd have lifted the day into App and passed it down. With three, two of them writing, a small store is less wiring, and switching screens no longer flashes Loading.",
    ],
    show: ["bookings.ts", "App.tsx", "Rooms.tsx", "MyBookings.tsx"],
    movedFrom: { "bookings.ts": "both screens" },
  },
  {
    title: "A slow backend",
    ask: "The booking API now sits behind a gateway and takes over a second to answer. A second click on the same hour reports the room as taken.",
    why: [
      "At 100 ms, waiting for the server and then reloading looks instant. At over a second, the booking has to show straight away, roll back if the server refuses it, and refetch once the server answers.",
      "TanStack Query has a step for each of the three, so it replaces the store, which only ever held the server's data.",
    ],
    show: ["queries.ts", "Rooms.tsx", "MyBookings.tsx", "App.tsx"],
  },
];
