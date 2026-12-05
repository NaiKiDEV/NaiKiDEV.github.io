import type { Stage, SystemDef } from "../kit/types";
import { drawing } from "./drawing";
import { model, type Setup } from "./model";

const oneServer: Setup = { servers: 1, broker: false, resume: false, presence: false, push: "inline" };
const apart: Setup = { ...oneServer, servers: 2 };
const broker: Setup = { ...apart, broker: true };
const resume: Setup = { ...broker, resume: true };
const presence: Setup = { ...resume, presence: true };
const queued: Setup = { ...presence, push: "queue" };

const stages: readonly Stage<Setup>[] = [
  {
    id: "one-server",
    title: "One server",
    people: 3_000,
    body: [
      "Every phone keeps a WebSocket open to the server. When a message comes in, the server saves it, has the push service notify whoever in the room isn't connected, then sends it to everyone who is. Typing and who's online go the same way.",
      "A few thousand people online fit on one machine without any trouble.",
    ],
    after: { label: "One server", setup: oneServer },
  },
  {
    id: "pub-sub",
    title: "Pub/sub",
    people: 30_000,
    body: [
      "One server couldn't hold everyone's sockets any more, so a second one went behind a load balancer. People in the same room end up on different servers, and a server only knows its own sockets. About half of every message never reaches anyone on the other one.",
      "Now each server publishes every message to a broker and subscribes to the rooms its people are in. Whatever comes back, it sends down its own sockets.",
    ],
    before: { label: "Each on its own", setup: apart },
    after: { label: "Through a broker", setup: broker },
  },
  {
    id: "sequence-numbers",
    title: "Sequence numbers",
    people: 100_000,
    body: [
      "Phones drop their socket every time they change networks or go to the background, and a deploy drops a whole server's worth at once. Each reconnect reloaded the latest messages of every room, and at this size those reloads swamp the database. Coming back takes seconds.",
      "Each message now gets the next number in its room when it's saved. The phone remembers the last number it saw in each room and asks only for what came after, which is usually nothing.",
    ],
    before: { label: "Reload every room", setup: broker },
    after: { label: "Resume from a number", setup: resume },
  },
  {
    id: "presence",
    title: "Typing and presence",
    people: 300_000,
    body: [
      "Typing and who's online still went the same way as messages, saved and then published. A phone sends a typing event with almost every key, so at this size they're most of what the broker and the database handle, and messages wait behind them.",
      "They now go through a separate presence service that saves nothing and drops what it can't keep up with. Phones send typing at most every few seconds.",
    ],
    before: { label: "With the messages", setup: resume },
    after: { label: "A channel of their own", setup: presence },
  },
  {
    id: "push-queue",
    title: "Push queue",
    people: 1_000_000,
    body: [
      "The server still called the push service itself before passing a message on. Apple and Google usually answer in about a tenth of a second and now and then take a few. At this volume every push connection on both servers is busy, and messages wait for a free one.",
      "The server now puts a job on a queue and goes straight on to delivering. Push workers take the jobs from there, so a slow push service only delays the notifications.",
    ],
    before: { label: "In the send", setup: presence },
    after: { label: "Queue and workers", setup: queued },
  },
];

export const system: SystemDef<Setup> = {
  slug: "chat",
  title: "Chat",
  summary: "An app where people talk to each other in rooms, and the parts I add to it as more people use it.",
  topics: ["http", "async", "state"],
  drawing,
  stages,
  model,
  scale: { min: 1_500, max: 2_000_000 },
  ledger: [
    { label: "Message", tag: "message", paint: "upload", slow: 1 },
    { label: "Reconnect", tag: "reconnect", paint: "read", slow: 1 },
    { label: "Typing", tag: "typing", paint: "job", slow: 1 },
    { label: "Push", tag: "push", paint: "hit", slow: 3 },
  ],
};
