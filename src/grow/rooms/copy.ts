import type { TopicId } from "../../data/topics";
import type { StageText } from "../kit/stages";

export const META = {
  slug: "rooms",
  topics: ["structure", "state"] as readonly TopicId[],
  stages: 5,
  title: "Growing a room booking app",
  summary: "A small React app for booking meeting rooms, grown from one component to a query cache, one request at a time.",
} as const;

export const STAGES: readonly StageText[] = [
  {
    title: "One component",
    ask: "Show me today's rooms by the hour and let me book a free one.",
    why: [
      "There's one screen and one endpoint, so the fetch, the state and the table sit in one file I can read top to bottom. If I split it now I'd be guessing where the seams go.",
    ],
    show: ["Rooms.tsx", "App.tsx"],
  },
  {
    title: "A second screen",
    ask: "I want my bookings in one list so I can cancel one.",
    why: [
      "The new screen loads the same day from the same endpoint, and cancelling needs the same handling for a 409 that booking has. For a throwaway I'd have copied the fetch calls across.",
      "In api.ts the URLs, the JSON and the errors have one home, and neither screen touches a Response any more.",
    ],
    show: ["api.ts", "Rooms.tsx", "MyBookings.tsx", "App.tsx"],
    movedFrom: { "api.ts": "Rooms.tsx" },
  },
  {
    title: "Rules",
    ask: "Two hours a day each, the focus booths an hour at a time, and nothing booked or cancelled once it has started.",
    why: [
      "While the only rule was taken or free, it fit in the button's disabled prop. Now there are four, both screens need some of them, and people want to know which one said no.",
      "In rules.ts they're plain functions of the day. I can test them without rendering anything, and the grid only asks whyNot.",
    ],
    show: ["rules.ts", "Rooms.tsx", "MyBookings.tsx", "api.ts"],
  },
  {
    title: "Shared state",
    ask: "Show how much of my two hours I've used at the top, and keep it right the moment I book or cancel.",
    why: [
      "Each screen loading its own copy of the day was fine while only one of them was ever on screen. The header sits above both and has to see what they change.",
      "With two readers I'd have lifted the day into App and passed it down. With three, two of them writing, a small store was less wiring, and switching screens stopped flashing Loading.",
    ],
    show: ["bookings.ts", "App.tsx", "Rooms.tsx", "MyBookings.tsx"],
    movedFrom: { "bookings.ts": "both screens" },
  },
  {
    title: "A slow backend",
    ask: "Booking moved behind the company gateway and takes over a second now. People click twice and get told their own room is taken.",
    why: [
      "At 100 ms, waiting for the server and reloading looked instant, so the store never had to be clever. At a second the booking has to show straight away, roll back if the server says no, and refetch after.",
      "A query cache already does all three, so TanStack Query replaced the store. Everything the store held was the server's data anyway.",
    ],
    show: ["queries.ts", "Rooms.tsx", "MyBookings.tsx", "App.tsx"],
  },
];
