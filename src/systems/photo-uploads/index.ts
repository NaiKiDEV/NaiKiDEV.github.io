import type { Stage, SystemDef } from "../kit/types";
import { drawing } from "./drawing";
import { model, type Setup } from "./model";

const oneServer: Setup = { servers: 1, files: "disk", uploads: "app", thumbs: "inline", cdn: false };
const twoDisks: Setup = { ...oneServer, servers: 2 };
const bucket: Setup = { ...twoDisks, files: "bucket" };
const direct: Setup = { ...bucket, uploads: "direct" };
const queued: Setup = { ...direct, thumbs: "queue" };
const edges: Setup = { ...queued, cdn: true };

const stages: readonly Stage<Setup>[] = [
  {
    id: "one-server",
    title: "One server",
    people: 20_000,
    body: [
      "Everything happens on the app server. It saves each upload and its thumbnails to its own disk and sends them back from there when someone opens a photo.",
      "For a small app that's fine, and it's where I'd start.",
    ],
    after: { label: "One server", setup: oneServer },
  },
  {
    id: "object-storage",
    title: "Object storage",
    people: 60_000,
    body: [
      "One server stopped being enough, so a second one went behind a load balancer. A photo now lives on whichever disk took the upload, and about half the requests for it land on the other server and get a 404. A redeploy onto a fresh machine would lose the files too.",
      "I moved the files into a bucket. Both servers write there, and the feed links straight to it.",
    ],
    before: { label: "A disk each", setup: twoDisks },
    after: { label: "Shared bucket", setup: bucket },
  },
  {
    id: "direct-uploads",
    title: "Direct uploads",
    people: 180_000,
    body: [
      "A phone on a slow connection takes seconds to send a photo, and an app worker sits on that connection the whole time. With enough uploads every worker is waiting on bytes and the feed queues up behind them.",
      "Now the app signs a short-lived upload URL and the phone sends the photo to the bucket itself. The app only hears about it once it's there.",
    ],
    before: { label: "Through the app", setup: bucket },
    after: { label: "Presigned URL", setup: direct },
  },
  {
    id: "thumbnail-queue",
    title: "Thumbnail queue",
    people: 540_000,
    body: [
      "Making the thumbnails takes about half a second of CPU per photo, and it still happened inside the request, on the same cores that serve the feed. At this rate there aren't enough cores and everything slows down together.",
      "The app now puts a job on a queue and answers straight away. Workers pick the jobs up at their own pace, and I add workers when the queue grows.",
    ],
    before: { label: "In the request", setup: direct },
    after: { label: "Queue and workers", setup: queued },
  },
  {
    id: "cdn",
    title: "CDN",
    people: 1_620_000,
    body: [
      "People look at photos far more often than they post them, and every view went to the bucket. For someone on another continent each image is a long round trip, more so when the connection is new.",
      "A CDN keeps copies of the popular images near them. Most views never reach the bucket now, and the ones that do fill the cache for the next person.",
    ],
    before: { label: "From the bucket", setup: queued },
    after: { label: "Through a CDN", setup: edges },
  },
];

export const system: SystemDef<Setup> = {
  slug: "photo-uploads",
  title: "Photo uploads",
  summary: "An app where people post photos and look at each other's, and the parts I add to it as more people use it.",
  topics: ["structure", "caching", "http"],
  drawing,
  stages,
  model,
  scale: { min: 10_000, max: 3_240_000 },
  ledger: [
    { label: "Upload", tag: "upload", paint: "upload" },
    { label: "Feed", tag: "feed", paint: "read", slow: 1 },
    { label: "Photo nearby", tag: "photo-near", paint: "read", slow: 1 },
    { label: "Photo far away", tag: "photo-far", paint: "read", slow: 1 },
  ],
};
