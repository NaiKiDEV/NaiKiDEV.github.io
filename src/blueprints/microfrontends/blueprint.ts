import type { Blueprint } from "../kit/types";
import { drawing } from "./drawing";

export const blueprint: Blueprint = {
  slug: "microfrontends",
  title: "Microfrontends",
  summary: "Splitting one web frontend into parts that teams deploy on their own, by route or by fragment, and when one deploy with module boundaries is enough.",
  topics: ["structure"],
  order: 12,
  size: { w: 720, h: 570 },
  intro: [
    "Microfrontends split one web frontend into parts that separate teams build and deploy on their own schedules, and put the parts together in the browser or on the server so that users see a single application. They address the coordination cost of a single build, in which every team's change waits for the same release. The variants differ in how the frontend is sliced, by route so that each part owns whole pages, or by fragment so that one page holds parts from several teams, and in how many applications host the same parts.",
    "The examples use the customer-facing site of a venue that sells tickets, split into event listings, a seat picker, checkout and the customer's account.",
  ],
  ...drawing,
  scenarios: [
    { id: "open", label: "Open the seat picker", tone: "read" },
    { id: "pick", label: "Hold a seat", tone: "write" },
    { id: "release", label: "Release checkout", tone: "write" },
    { id: "broken", label: "Broken release", tone: "fail" },
  ],
  sections: [
    {
      id: "one-release",
      title: "One build, one release",
      variant: "one",
      focus: ["deploy", "pipeline"],
      play: "release",
      body: [
        "A single-page application with modules for listings, the [[seats|seat picker]], [[checkout|checkout]] and the [[account|account]] compiles into [[deploy|one build]] and ships in one release. A fix to checkout goes out together with every other change merged since the last release, so it waits until all of them are ready, and rolling it back also rolls back everyone else's work.",
        "With a few teams that agree on a release schedule, this costs little. With many teams changing the same application every day, the shared release becomes a queue that all of them wait in, and a failing test in one area holds up the others.",
      ],
    },
    {
      id: "shell",
      title: "The shell and its parts",
      variant: "vertical",
      focus: ["shell", "manifest", "cdn"],
      play: "open",
      body: [
        "A microfrontend architecture replaces the single build with separately deployed parts (also called microfrontends, micro apps or remotes) and one application that hosts them, the [[shell|shell]]. The shell owns the layout, the top-level routes, sign-in and the loading of parts, and it contains none of the parts' code.",
        "To show a page, the shell matches the URL to a part, asks the [[manifest|manifest]] which version of that part is current and where its files are, fetches them from the [[cdn|CDN]] and mounts the part into an element on the page. Every part exports the functions the shell calls for this, at least a mount and an unmount, which is the contract single-spa is built on. Module Federation, now in a stable 2.0 that also runs on Rspack and Vite, is a common way to load the code.",
      ],
    },
    {
      id: "vertical",
      title: "Vertical slices",
      variant: "vertical",
      focus: ["team-events", "team-seats", "team-checkout", "team-account"],
      play: "pick",
      body: [
        "Vertical slicing gives each part one business capability and the routes that belong to it. The [[team-events|listings]], [[team-seats|seat picker]], [[team-checkout|checkout]] and [[team-account|account]] teams each own their pages from the screen down to the API calls. A page belongs to exactly one part, so the shell picks the part from the URL alone.",
        "Moving from the seat picker to checkout is a route change. The shell unmounts one part, loads the other if it isn't loaded yet and mounts it. The two parts share no memory, so what checkout needs, such as the id of the seat hold, travels in the URL or through the backend. Next.js multi-zones apply the same slicing on the server: each zone is a separate application that serves a set of paths, and a link between zones is a full page load.",
      ],
    },
    {
      id: "bff",
      title: "A backend for each part",
      variant: "vertical",
      focus: ["bff-events", "bff-seats", "bff-checkout", "bff-account"],
      play: "open",
      body: [
        "A backend for frontend (BFF) is a server that exists only to serve one frontend. It calls the shared APIs, combines their results and returns data in the shape that frontend's screens need. Sam Newman described the pattern for separate web and mobile clients, and with vertical slices it extends to one BFF per part, owned by the part's team.",
        "A team can then change a screen and the data behind it in one release, without waiting for a new endpoint in the [[api|Tickets API]]. The cost is one more service per team to run, and rules that belong in the shared API, such as how a price is calculated, can end up copied into several BFFs.",
      ],
    },
    {
      id: "fragments",
      title: "Fragments on one page",
      variant: "fragments",
      focus: ["page"],
      play: "open",
      body: [
        "Horizontal slicing puts parts from several teams on one page. An event page can combine the [[events|event details]], the [[seats|seat picker]], a [[checkout|basket]] and the [[account|account menu]], each mounted by the shell into its own element.",
        "It fits pages where several capabilities meet, and it needs more coordination than vertical slices. The page is complete only when every part on it has loaded, every part adds requests to the first view, and the teams share one layout that all of them have to respect.",
      ],
    },
    {
      id: "messages",
      title: "Parts that talk to each other",
      variant: "fragments",
      focus: ["seats", "checkout", "e-seats-checkout"],
      play: "pick",
      body: [
        "Parts on one page still don't import each other, because an import would tie their releases together. When a seat is held, the seat picker publishes a [[e-seats-checkout|seat held event]] on a small event channel, and the basket, which subscribed when it was mounted, updates itself. The seat picker doesn't know whether anything is listening.",
        "A shared global store is shorter to write, but every part then depends on the shape of the store, and changing that shape needs a release of all of them at the same time.",
      ],
    },
    {
      id: "releases",
      title: "Independent releases",
      variant: "vertical",
      focus: ["pipeline", "manifest", "cdn", "checkout"],
      play: "release",
      body: [
        "A part's [[pipeline|pipeline]] uploads the new files to the CDN under new file names first and then points the manifest at them, so no shell is ever sent to files that don't exist yet. The next time a shell loads the part, it gets the new version. No other part is rebuilt, and rolling back means pointing the manifest at the previous version again.",
        "The shell and the parts now go live at different times and have to stay compatible across releases. The mount contract, the events between parts, the URL patterns and any libraries they share become interfaces, and changing one of them takes a version that supports both the old and the new form until every part has moved.",
      ],
    },
    {
      id: "failure",
      title: "When a part fails",
      variant: "fragments",
      focus: ["shell", "seats", "pipeline", "manifest"],
      play: "broken",
      body: [
        "Because the shell loads each part at runtime, a part can fail on its own: its files may not load, or its code may throw while mounting. The shell catches both and renders a fallback in that part's element, and the other parts on the page keep working.",
        "Pointing the manifest back at the last good version fixes every page on its next load, without a build. A single application catches a throwing module the same way with an error boundary, but its fix or rollback is a release of the whole application.",
      ],
    },
    {
      id: "shells",
      title: "Several shells",
      variant: "shells",
      focus: ["shell", "boxoffice", "both"],
      play: "open",
      body: [
        "The same parts can be hosted by more than one shell. A [[boxoffice|box office]] app for staff at the venue counter reuses the [[both|seat picker and checkout]] from the customer site, with its own layout, staff sign-in and routes, and leaves out listings and the customer account.",
        "A part hosted by several shells can't assume which one it's in. It takes its base path, the signed-in user and a way to navigate from the shell that mounts it, and it never reads a shell's globals. One release of the part reaches every shell at once, so it has to be tested in each of them.",
        "I've built this setup with several shells in the single-spa style, each running a different set of parts, all loaded with Module Federation. I'd treat the mount contract as a versioned interface from the start, because changing it later means changing every shell.",
      ],
    },
    {
      id: "cost",
      title: "What it costs",
      variant: "vertical",
      focus: [],
      body: [
        "Every part brings its own repository or project, pipeline, hosting and monitoring, and the shell and the manifest need an owner too. Libraries that several parts use are either bundled into each part, so users download them more than once, or shared at runtime, which adds version ranges and load order to every release. A consistent look depends on a shared design system that each part upgrades on its own schedule, so two parts can show different versions of the same button for a while.",
        "A change that crosses parts, such as a new step between the seat picker and checkout, needs releases from two teams in the right order. Local development needs either every part running or a way to load the others from a shared environment. Thoughtworks, which named the approach in 2016, later warned against using it to mix several frameworks on one page, which it called micro frontend anarchy.",
      ],
    },
    {
      id: "modular",
      title: "One deploy with module boundaries",
      variant: "one",
      focus: ["deploy", "events", "seats", "checkout", "account"],
      play: "open",
      body: [
        "Much of what teams want from microfrontends is clear ownership and boundaries, and both fit inside one deploy. In a modular monolith each area is a module or package with one public entry point, and a lint rule in the build rejects imports that go around it. Nx's module boundary rule is one example: projects get tags, and a dependency is allowed only between tags the configuration permits. Code owners per folder give each team review control over its area.",
        "What one deploy doesn't give is a release per team. It is enough while one release schedule suits every team and the build stays fast, and it keeps one copy of each library, one router and type checks across the boundaries. A module that is only used through its entry point can later become a part with little change to the code around it.",
      ],
    },
    {
      id: "choosing",
      title: "Choosing between them",
      variant: "shells",
      focus: [],
      body: [
        "I'd start with one deploy and enforced boundaries, and move an area into a part when its team needs a release schedule of its own or when a second application has to host it. Once parts exist, vertical slices are the default, because each page has one owner and the shell routes on the URL alone. Fragments are worth their coordination on the few pages where several capabilities meet, and several shells pay off when two applications share screens.",
      ],
    },
  ],
  compare: {
    title: "Side by side",
    rows: [
      {
        label: "Deploys",
        values: { one: "One for the whole app", vertical: "One per part, plus the shell", fragments: "One per part, plus the shell", shells: "One per part, plus each shell" },
      },
      {
        label: "Releasing checkout ships",
        values: { one: "Every module", vertical: "Checkout only", fragments: "Checkout only", shells: "Checkout, to both shells" },
      },
      {
        label: "A page is built from",
        values: { one: "Modules in one bundle", vertical: "One part", fragments: "Several parts", shells: "One part, chosen by each shell's routes" },
      },
      {
        label: "Data for the next step",
        values: { one: "Shared memory", vertical: "URL or backend", fragments: "Events on the page", shells: "URL or backend" },
      },
      {
        label: "A part that throws",
        values: { one: "Error boundary, fixed by a full release", vertical: "Fallback inside the shell's layout", fragments: "Fallback in its element, the rest of the page works", shells: "Fallback in every shell that hosts it" },
      },
      {
        label: "Fits",
        values: { one: "Teams that can share one release", vertical: "Areas with separate owners and schedules", fragments: "Pages where several capabilities meet", shells: "Applications that share screens" },
      },
    ],
  },
  related: [
    { label: "Shared dependencies in microfrontends", href: "/blueprints/microfrontend-dependencies/" },
    { label: "Routing and communication between microfrontends", href: "/blueprints/microfrontend-routing/" },
    { label: "Bounded contexts", href: "/blueprints/bounded-contexts/" },
  ],
};
