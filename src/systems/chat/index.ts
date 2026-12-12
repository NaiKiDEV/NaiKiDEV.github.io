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
      "Every phone keeps a WebSocket open to the chat server. When a message comes in, the server saves it, has the push service (Apple's or Google's) wake the phones in the room that aren't connected, then sends it to everyone who is. Presence updates (who's online and who's typing) go the same way.",
      "At a few thousand people online, one machine holds every socket with room to spare.",
    ],
    after: { label: "One server", setup: oneServer },
  },
  {
    id: "pub-sub",
    title: "Pub/sub broker",
    people: 30_000,
    body: [
      "At this load one server can't hold every socket, so a second one runs behind a load balancer. People in the same room end up on different servers, and a server only knows its own sockets, so about half the deliveries of every message fail.",
      "A pub/sub broker is a service that takes each published message and forwards it to every subscriber of its topic. Each server publishes every message to the broker, subscribes to the rooms its people are in, and sends what arrives down its own sockets.",
    ],
    before: { label: "Each on its own", setup: apart },
    after: { label: "Through the broker", setup: broker },
  },
  {
    id: "sequence-numbers",
    title: "Sequence numbers",
    people: 100_000,
    body: [
      "Phones drop their socket every time they change networks or go to the background, and a deploy drops a whole server's worth at once. Each reconnect reloads the latest messages of every room, and at this size those reloads swamp the database, so coming back takes seconds.",
      "Each message now gets the next number in its room when it's saved. The phone remembers the last number it saw in each room and asks only for what came after, which is usually nothing.",
    ],
    before: { label: "Reload every room", setup: broker },
    after: { label: "Resume from a number", setup: resume },
  },
  {
    id: "presence",
    title: "Presence service",
    people: 300_000,
    body: [
      "Presence updates still go the same way as messages, saved and then published. A phone sends a typing update with almost every key, so at this size they're most of what the broker and the database handle, and messages wait behind them.",
      "They now go through a presence service that saves nothing and drops what it can't keep up with, and phones send a typing update at most every few seconds.",
    ],
    before: { label: "With the messages", setup: resume },
    after: { label: "Presence service", setup: presence },
  },
  {
    id: "push-queue",
    title: "Push queue",
    people: 1_000_000,
    body: [
      "The server still calls the push service itself before passing a message on. Apple and Google usually answer in about a tenth of a second and now and then take a few seconds. At this volume every push connection on both servers is busy, and messages wait for a free one.",
      "The server now puts a job on a push queue and goes straight on to delivering. Push workers take the jobs from there, so a slow push service only delays the notifications.",
    ],
    before: { label: "In the send", setup: presence },
    after: { label: "Push queue", setup: queued },
  },
];

export const system: SystemDef<Setup> = {
  slug: "chat",
  title: "Chat",
  summary: "The parts a chat app with rooms needs as it grows from 3,000 to a million people online.",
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
