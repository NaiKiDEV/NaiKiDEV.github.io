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
      "I'd start here, because there's one machine to deploy and every file sits on the disk of the server that reads it.",
    ],
    after: { label: "One server", setup: oneServer },
  },
  {
    id: "object-storage",
    title: "Object storage",
    people: 60_000,
    body: [
      "At this load one server isn't enough, so a second one runs behind a load balancer. A photo lives on whichever disk took the upload, and about half the requests for it land on the other server and get a 404. A redeploy onto a fresh machine would lose the files too.",
      "The files move to object storage, a separate service that keeps files by name and serves them over HTTP. Both servers write there, and the feed links to it directly.",
    ],
    before: { label: "A disk each", setup: twoDisks },
    after: { label: "Object storage", setup: bucket },
  },
  {
    id: "direct-uploads",
    title: "Presigned URLs",
    people: 180_000,
    body: [
      "A phone on a slow connection takes seconds to send a photo, and an app worker sits on that connection the whole time. With enough uploads every worker is waiting on bytes and the feed queues up behind them.",
      "Now the app hands the phone a presigned URL, a short-lived link signed to allow one upload into object storage. The phone sends the photo there itself, and the app only hears about it once it has arrived.",
    ],
    before: { label: "Through the app", setup: bucket },
    after: { label: "Presigned URL", setup: direct },
  },
  {
    id: "thumbnail-queue",
    title: "Thumbnail queue",
    people: 540_000,
    body: [
      "Making the thumbnails takes about half a second of CPU per photo, and it still happens inside the request, on the same cores that serve the feed. At this rate there aren't enough cores, and uploads and the feed slow down together.",
      "The app now puts a job on a thumbnail queue and answers straight away. Thumbnail workers take the jobs at their own pace, and more workers start when the queue grows.",
    ],
    before: { label: "In the request", setup: direct },
    after: { label: "Thumbnail queue", setup: queued },
  },
  {
    id: "cdn",
    title: "CDN",
    people: 1_620_000,
    body: [
      "People look at photos far more often than they post them, and every view still goes to object storage. For someone on another continent each image is a long round trip, longer still when the connection is new.",
      "A CDN (content delivery network) keeps copies of the popular images on CDN edges, servers placed near the people viewing them. Most views never reach object storage, and the ones that do fill the edge's cache for the next person.",
    ],
    before: { label: "From object storage", setup: queued },
    after: { label: "Through a CDN", setup: edges },
  },
];

export const system: SystemDef<Setup> = {
  slug: "photo-uploads",
  title: "Photo uploads",
  summary: "The parts a photo-sharing app needs as it grows from 20,000 to 1.6 million people.",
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
