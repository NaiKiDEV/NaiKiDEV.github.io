import type { Blueprint } from "../kit/types";

const browser = { x: 140, y: 4, w: 140, h: 32 };
const shell = { x: 130, y: 90, w: 160, h: 46 };
const events = { x: 22, y: 230, w: 96, h: 46 };
const seats = { x: 188, y: 230, w: 96, h: 46 };
const checkout = { x: 354, y: 230, w: 96, h: 46 };
const cdn = { x: 540, y: 60, w: 100, h: 62 };
const lower = { x: 540, y: 250, w: 100, h: 62 };
const pipeline = { x: 300, y: 400, w: 140, h: 46 };
const page = { x: 10, y: 56, w: 506, h: 240 };

const parts = { browser, shell, events, seats, checkout, cdn, pipeline };

export const blueprint: Blueprint = {
  slug: "microfrontend-composition",
  title: "Composing microfrontends",
  summary: "Where separately built parts of a frontend are put together into one page, and how a shell finds, caches and rolls back the parts it loads.",
  topics: ["structure"],
  order: 13,
  size: { w: 720, h: 470 },
  intro: [
    "A frontend split into separately built parts, also called microfrontends, micro apps or remotes, has to be put back together before a user sees a page. Composition is where that happens: at build time, when the parts are packages compiled into one app; on a server or at the edge, when their HTML fragments are stitched into one response; or in the browser, when a shell (the app that owns the layout and the top-level routes) loads each part's code at runtime, sometimes into an iframe. The choice decides whether a part can be released on its own, how many requests a page load makes, and how far one part can affect another.",
    "The examples use a venue's ticket shop: a shell with three parts, Events for listings, Seats for the seat picker and Checkout.",
  ],
  pieces: [
    { id: "browser", label: "Browser", shape: "actor" },
    { id: "shell", label: "Shell", sub: "layout, routes" },
    { id: "events", label: "Events", sub: "listings" },
    { id: "seats", label: "Seats", sub: "seat picker" },
    { id: "checkout", label: "Checkout", sub: "payment" },
    { id: "cdn", label: "CDN", sub: "static files", shape: "store" },
    { id: "manifest", label: "Manifest", sub: "entry URLs", shape: "store" },
    { id: "registry", label: "Registry", sub: "packages", shape: "store" },
    { id: "pipeline", label: "Seats pipeline", sub: "build and deploy" },
  ],
  regions: [
    { id: "bundle", label: "One build, one deploy" },
    { id: "page", label: "In the page" },
  ],
  arrows: [
    { id: "c-browser-cdn", from: "browser", to: "cdn", kind: "call" },
    { id: "c-browser-shell", from: "browser", to: "shell", kind: "call" },
    { id: "c-shell-events", from: "shell", to: "events", kind: "call" },
    { id: "c-shell-seats", from: "shell", to: "seats", kind: "call" },
    { id: "c-shell-checkout", from: "shell", to: "checkout", kind: "call" },
    { id: "c-shell-cdn", from: "shell", to: "cdn", kind: "call" },
    { id: "c-shell-manifest", from: "shell", to: "manifest", kind: "call" },
    { id: "c-shell-registry", from: "shell", to: "registry", kind: "call", label: "install" },
    { id: "c-events-cdn", from: "events", to: "cdn", kind: "call" },
    { id: "c-seats-cdn", from: "seats", to: "cdn", kind: "call" },
    { id: "c-checkout-cdn", from: "checkout", to: "cdn", kind: "call" },
    { id: "c-pipeline-cdn", from: "pipeline", to: "cdn", kind: "call" },
    { id: "c-pipeline-manifest", from: "pipeline", to: "manifest", kind: "call" },
    { id: "c-pipeline-registry", from: "pipeline", to: "registry", kind: "call", label: "publish" },
    { id: "c-pipeline-seats", from: "pipeline", to: "seats", kind: "call" },
  ],
  variants: [
    {
      id: "build",
      label: "Build time",
      pieces: { ...parts, registry: lower },
      regions: { bundle: page },
      subs: { shell: "one bundle", events: "package", seats: "package", checkout: "package" },
      arrowLabels: { "c-shell-cdn": "deploy" },
      arrows: ["c-browser-cdn", "c-shell-events", "c-shell-seats", "c-shell-checkout", "c-shell-registry", "c-shell-cdn", "c-pipeline-registry"],
    },
    {
      id: "server",
      label: "Server or edge",
      pieces: { ...parts, manifest: lower },
      regions: {},
      subs: { shell: "edge or server", events: "HTML fragment", seats: "HTML fragment", checkout: "HTML fragment" },
      arrows: [
        "c-browser-shell",
        "c-browser-cdn",
        "c-shell-manifest",
        "c-shell-events",
        "c-shell-seats",
        "c-shell-checkout",
        "c-pipeline-seats",
        "c-pipeline-cdn",
        "c-pipeline-manifest",
      ],
    },
    {
      id: "client",
      label: "Client runtime",
      pieces: { ...parts, manifest: lower },
      regions: { page },
      subs: { shell: "loads and mounts" },
      arrows: ["c-browser-cdn", "c-shell-manifest", "c-shell-cdn", "c-shell-events", "c-shell-seats", "c-shell-checkout", "c-pipeline-cdn", "c-pipeline-manifest"],
    },
    {
      id: "iframe",
      label: "Iframes",
      pieces: { ...parts, manifest: lower },
      regions: { page },
      subs: { shell: "places frames", events: "iframe", seats: "iframe", checkout: "iframe" },
      arrows: [
        "c-browser-cdn",
        "c-shell-manifest",
        "c-shell-events",
        "c-shell-seats",
        "c-shell-checkout",
        "c-events-cdn",
        "c-seats-cdn",
        "c-checkout-cdn",
        "c-pipeline-cdn",
        "c-pipeline-manifest",
      ],
    },
  ],
  scenarios: [
    { id: "load", label: "Load the seat page", tone: "read" },
    { id: "checkout", label: "Go to checkout", tone: "read" },
    { id: "release", label: "Release Seats", tone: "write" },
    { id: "rollback", label: "Roll back Seats", tone: "event" },
    { id: "fail", label: "Seats fails to load", tone: "fail" },
  ],
  sections: [
    {
      id: "build-time",
      title: "Build-time composition",
      variant: "build",
      focus: ["bundle", "registry", "pipeline"],
      play: "release",
      body: [
        "At build time each part is published as a versioned package to a [[registry|registry]], and the [[shell|shell]] installs the packages and compiles them into one bundle with one deploy. The parts share one copy of every library, the type checker sees every call between them, and the browser loads nothing it wouldn't load for a single app.",
        "A new version of the seat picker reaches users only after the shell installs it, builds and deploys, so the team that owns it waits for the shell's release and ships with whatever else changed in it. Rolling back one part means a new build with the older package, or redeploying an older bundle, which also takes back everything else released since. When teams accept a shared release, a monorepo with enforced module boundaries gives the same result without publishing packages.",
      ],
    },
    {
      id: "server",
      title: "Composing on the server or at the edge",
      variant: "server",
      focus: ["shell", "events", "seats", "c-browser-shell"],
      play: "load",
      body: [
        "With server-side composition the [[shell|shell]] runs on a server or at the edge and assembles each response. For each page it reads the [[manifest|manifest]], a document that maps each part to the address it is served from, requests an HTML fragment from the service of each part the page needs, and inserts the fragments into its layout. Each part deploys its service separately, so a release changes the next response without a shell release, and the page renders before any JavaScript runs.",
        "With Edge Side Includes, the layout contains a tag that a CDN such as Akamai or Fastly, or a cache such as Varnish, replaces with the fetched fragment. A composing service can do more, such as streaming the layout first and each fragment as it arrives. Fragments that need JavaScript still load scripts and styles from the [[cdn|CDN]] and attach their behaviour to the server-rendered HTML, a step called hydration, which brings back the shared-library and loading-order questions of client-side composition.",
        "The coarsest form composes by URL only. A proxy sends each path prefix to a different app, as Next.js multi-zones and Vercel Microfrontends do, and moving from one app to another is a full page load.",
      ],
    },
    {
      id: "slow-fragment",
      title: "A slow or failing fragment",
      variant: "server",
      focus: ["shell", "seats", "c-shell-seats"],
      play: "fail",
      body: [
        "A composed response waits for its fragments, so without a limit the page is as slow as the slowest part and fails when any part fails. The shell gives each fragment a timeout and puts fallback markup in the slot when a fragment is late or returns an error, and the rest of the page is served as usual.",
        "Streaming changes what a late fragment costs. When the layout and the fast fragments are flushed first, a slow fragment delays only its own slot, but the status code and headers have already gone out, so a failure after that point can only be shown in the page.",
      ],
    },
    {
      id: "client",
      title: "Loading parts in the browser",
      variant: "client",
      focus: ["shell", "manifest", "cdn", "c-shell-manifest", "c-shell-cdn"],
      play: "load",
      body: [
        "In client-side composition the browser downloads the [[shell|shell]] as a single-page app. The shell fetches the [[manifest|manifest]], loads the entry file of each part the current route needs from the [[cdn|CDN]], and mounts the part into the page. A part is released by uploading its files and changing its manifest entry, and the next page load picks it up without a shell release.",
        "Module Federation is a common tool for this. Its runtime loads a part by URL and shares libraries between the parts, and version 2 has each part's build describe its entry, assets and shared libraries in a JSON file the runtime reads before loading. Native Federation does the same with standard ES modules and an import map, the browser feature that maps a module name to a URL, supported in all major browsers since 2023. Either way the page makes more requests before it is usable than a single bundle does, and the shell needs a fallback for a part that doesn't arrive.",
      ],
    },
    {
      id: "lifecycle",
      title: "Mount and unmount",
      variant: "client",
      focus: ["shell", "events", "seats", "checkout"],
      play: "checkout",
      body: [
        "A shell that hosts parts from several teams needs one way to start and stop them. In the style of single-spa, a framework built around this, each part exports lifecycle functions: bootstrap runs once before the first mount, mount renders into an element the shell provides, and unmount removes everything the part created. The shell decides from the URL which parts are active and calls mount and unmount as the route changes.",
        "Unmount matters because the page is never reloaded. Listeners, timers and subscriptions that a part leaves behind keep running after the user has moved on, and they add up with every visit to the route. A custom element gives the same boundary through the browser's own lifecycle: it renders when it is connected to the page and cleans up when it is disconnected, and the shell only places it.",
        "Whatever the mechanism, a part that receives an element and a few values from the shell and nothing else can run in another shell or be rewritten in another framework, which is what lets several shells load different sets of the same parts.",
      ],
    },
    {
      id: "iframes",
      title: "Iframes",
      variant: "iframe",
      focus: ["events", "seats", "checkout", "c-events-cdn", "c-seats-cdn"],
      play: "load",
      body: [
        "An iframe gives each part its own document, with its own globals, styles and copy of its framework. A part's styles and scripts stay inside its frame, and a frame served from another origin can't read the shell's page at all, which makes iframes the usual choice for content from another company or an old app that can't be changed.",
        "The cost comes from each part being a separate page. It downloads its own copy of every library, its height has to be measured and sent to the shell, a dialog can't extend past the frame, and the shell and the part talk only through postMessage, the browser API for sending messages between windows. Web Fragments, a newer approach, runs each part's scripts in a hidden iframe while its markup stays in the main document, to keep the script isolation without those layout limits.",
      ],
    },
    {
      id: "manifest",
      title: "Finding a part",
      variant: "client",
      focus: ["manifest", "c-shell-manifest", "c-pipeline-manifest"],
      body: [
        "The shell has to know, at runtime, the URL of each part's entry file. URLs compiled into the shell tie every part release to a shell release again. The [[manifest|manifest]] moves that decision out of the build: each environment, such as staging and production, has its own, and a release ends by changing one entry.",
        "Each entry points at a versioned path that is never overwritten. Old files stay on the [[cdn|CDN]] after a release, so a tab opened earlier can still load the version it expects, and going back to an earlier version needs no upload.",
      ],
    },
    {
      id: "cache",
      title: "Cache headers",
      variant: "client",
      focus: ["browser", "cdn", "manifest"],
      play: "load",
      body: [
        "A file whose name contains a hash of its content never changes, so the [[cdn|CDN]] serves it with a long max-age and the immutable directive, and the browser reuses it on later visits without a request. The [[manifest|manifest]] and any file with a fixed name, such as the page itself, are served with no-cache, so the browser asks every time and gets a short not-modified response when nothing changed.",
        "A manifest with a long max-age keeps sending browsers to the previous release until it expires, including after a rollback. A file at a fixed name marked immutable stays in every browser that has it, whatever is deployed in the meantime.",
      ],
      snippet: {
        lang: "text",
        code: `/seats/2.4.0/entry.3f9a1c.js
Cache-Control: public, max-age=31536000, immutable

/manifest.json
Cache-Control: no-cache`,
      },
    },
    {
      id: "skew",
      title: "Version skew",
      variant: "client",
      focus: ["browser", "manifest", "seats"],
      play: "release",
      body: [
        "A release doesn't reach pages that are already open. A tab keeps the shell and the manifest it loaded, so after a part is released, new page loads get the new version while open tabs keep the old one until they reload. With versioned paths that is safe, because the old files are still there.",
        "Skew becomes a problem at the boundary between the shell and a part, when a new part expects something from the shell that an older shell doesn't provide. With several shells loading the same part, each released on its own schedule, the part has to work with the oldest shell that still loads it. The rules are those of any public API: the shell adds to what it passes at mount without removing anything, a part treats anything new from the shell as optional, and a breaking change ships as a new entry next to the old one.",
      ],
    },
    {
      id: "rollback",
      title: "Rolling back",
      variant: "client",
      focus: ["manifest", "pipeline", "c-pipeline-manifest"],
      play: "rollback",
      body: [
        "With old files kept on the CDN, a rollback is a manifest change: the part's entry goes back to the previous version, and the next page load uses it. Nothing is built or uploaded, so a rollback takes effect as fast as the manifest's caching allows.",
        "Open tabs keep the broken version until they reload. A shell can check the manifest again on navigation and remount a part whose entry changed, which the Module Federation runtime supports by replacing a part it has already registered, at the cost of the part's state being reset in front of the user.",
      ],
    },
    {
      id: "choosing",
      title: "Choosing where to compose",
      variant: "client",
      focus: [],
      body: [
        "Build time is the cheapest at runtime and gives up independent releases. Server or edge composition renders the first view fastest and works before JavaScript loads, and puts a composing service in front of every request. Client-side composition gives independent releases with single-page navigation, and pays with extra requests, a loader in the shell, and the manifest and cache rules. Iframes fit parts that must not be able to affect the page around them.",
        "The approaches combine. A server can compose the first view while the browser loads parts for later navigation, and an iframe can hold one untrusted part inside a page composed in the browser. Where several teams ship into one single-page app on their own schedules, I'd compose in the browser.",
      ],
    },
  ],
  compare: {
    title: "Side by side",
    rows: [
      {
        label: "Release a part",
        values: { build: "With a shell release", server: "Deploy its service", client: "Upload, change the manifest", iframe: "Upload, change the manifest" },
      },
      {
        label: "Parts meet in",
        values: { build: "The shell's build", server: "The shell on a server", client: "The shell in the browser", iframe: "Frames in the shell's page" },
      },
      {
        label: "Isolation",
        values: { build: "None", server: "Separate services, one page", client: "One page, shared globals", iframe: "Separate documents" },
      },
      {
        label: "Shared libraries",
        values: { build: "One copy", server: "Per fragment unless shared", client: "Shared at runtime", iframe: "A copy per frame" },
      },
      {
        label: "A part fails",
        values: { build: "No separate load to fail", server: "Fallback after a timeout", client: "Fallback in its slot", iframe: "Fallback when the frame isn't ready" },
      },
      {
        label: "Roll back a part",
        values: { build: "Rebuild or redeploy everything", server: "Repoint the manifest", client: "Repoint the manifest", iframe: "Repoint the manifest" },
      },
      {
        label: "Fits",
        values: { build: "One release for all teams", server: "Fast first render", client: "Teams on their own schedules", iframe: "Untrusted or legacy parts" },
      },
    ],
  },
  related: [
    { label: "Microfrontends", href: "/blueprints/microfrontends/" },
    { label: "Shared dependencies in microfrontends", href: "/blueprints/microfrontend-dependencies/" },
    { label: "Routing and communication between microfrontends", href: "/blueprints/microfrontend-routing/" },
  ],
};
