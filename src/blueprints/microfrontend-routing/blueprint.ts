import type { Blueprint } from "../kit/types";

const shellRow = {
  browser: { x: 40, y: 4, w: 140, h: 32 },
  idp: { x: 285, y: 4, w: 150, h: 32 },
  manifest: { x: 550, y: 4, w: 140, h: 62 },
  router: { x: 40, y: 112, w: 140, h: 46 },
  session: { x: 290, y: 112, w: 140, h: 46 },
  seats: { x: 40, y: 260, w: 140, h: 46 },
  checkout: { x: 550, y: 260, w: 140, h: 46 },
  basket: { x: 290, y: 380, w: 140, h: 46 },
  account: { x: 550, y: 380, w: 140, h: 46 },
  api: { x: 40, y: 520, w: 140, h: 46 },
};

const side = { x: 560, y: 112, w: 130, h: 46 };
const shell = { x: 20, y: 76, w: 680, h: 104 };

const oneShellArrows = [
  "c-browser-router",
  "c-router-manifest",
  "c-router-seats",
  "c-router-checkout",
  "c-router-account",
  "c-seats-router",
  "c-seats-session",
  "c-basket-session",
  "c-session-idp",
  "c-seats-api",
  "c-basket-api",
];

export const blueprint: Blueprint = {
  slug: "microfrontend-routing",
  title: "Routing and communication between microfrontends",
  summary: "How a shell and its separately deployed parts share the URL, sign-in and news of each other's changes, and how the page survives a part that fails.",
  topics: ["structure"],
  order: 15,
  size: { w: 720, h: 620 },
  intro: [
    "A microfrontend architecture splits one frontend into separately deployed pieces, known as microfrontends, micro apps or remotes and called parts here, and a shell that owns the page layout, the top-level routes and sign-in and loads the parts. Routing decides which part runs for a URL. Communication is how parts learn about each other's changes without importing each other's code.",
    "The variants differ in how that news travels, through the URL alone, a shared store or an event channel, and a fourth adds a second shell that hosts the same parts. The examples use the customer site of a venue that sells tickets, with parts for picking seats, checkout and the customer's account, and a basket in the header.",
  ],
  pieces: [
    { id: "browser", label: "Browser", sub: "address bar", shape: "actor" },
    { id: "idp", label: "Identity provider", shape: "external" },
    { id: "manifest", label: "Manifest", sub: "part URLs", shape: "store" },
    { id: "router", label: "Router", sub: "prefix to part" },
    { id: "session", label: "Session", sub: "sign-in, tokens" },
    { id: "store", label: "Shared store", sub: "one state object" },
    { id: "channel", label: "Event channel", sub: "typed messages" },
    { id: "seats", label: "Seats", sub: "seat picker" },
    { id: "checkout", label: "Checkout", sub: "payment" },
    { id: "basket", label: "Basket", sub: "in the header" },
    { id: "account", label: "Account", sub: "orders, profile" },
    { id: "api", label: "Tickets API", shape: "external" },
    { id: "orouter", label: "Router", sub: "staff routes" },
    { id: "osession", label: "Session", sub: "staff sign-in" },
  ],
  regions: [
    { id: "shell", label: "Shell" },
    { id: "office", label: "Box office" },
  ],
  arrows: [
    { id: "c-browser-router", from: "browser", to: "router", kind: "call", label: "URL" },
    { id: "c-router-manifest", from: "router", to: "manifest", kind: "call" },
    { id: "c-router-seats", from: "router", to: "seats", kind: "call" },
    { id: "c-router-checkout", from: "router", to: "checkout", kind: "call" },
    { id: "c-router-account", from: "router", to: "account", kind: "call" },
    { id: "c-seats-router", from: "seats", to: "router", kind: "call", label: "navigate", bend: 70 },
    { id: "c-seats-session", from: "seats", to: "session", kind: "call" },
    { id: "c-basket-session", from: "basket", to: "session", kind: "call", label: "token" },
    { id: "c-session-idp", from: "session", to: "idp", kind: "call", label: "refresh" },
    { id: "c-seats-api", from: "seats", to: "api", kind: "call" },
    { id: "c-basket-api", from: "basket", to: "api", kind: "call" },
    { id: "c-seats-store", from: "seats", to: "store", kind: "call", label: "write" },
    { id: "c-basket-store", from: "basket", to: "store", kind: "call", label: "read" },
    { id: "e-seats-channel", from: "seats", to: "channel", kind: "event", label: "publish" },
    { id: "e-channel-basket", from: "channel", to: "basket", kind: "event", label: "deliver" },
    { id: "c-browser-orouter", from: "browser", to: "orouter", kind: "call", label: "URL" },
    { id: "c-orouter-manifest", from: "orouter", to: "manifest", kind: "call" },
    { id: "c-orouter-seats", from: "orouter", to: "seats", kind: "call" },
    { id: "c-orouter-checkout", from: "orouter", to: "checkout", kind: "call" },
    { id: "c-seats-orouter", from: "seats", to: "orouter", kind: "call", label: "navigate", bend: -45 },
    { id: "c-seats-osession", from: "seats", to: "osession", kind: "call", label: "token" },
    { id: "c-osession-idp", from: "osession", to: "idp", kind: "call", label: "refresh" },
  ],
  variants: [
    {
      id: "url",
      label: "URL only",
      pieces: shellRow,
      regions: { shell },
      arrows: oneShellArrows,
    },
    {
      id: "store",
      label: "Shared store",
      pieces: { ...shellRow, store: side },
      regions: { shell },
      arrows: [...oneShellArrows, "c-seats-store", "c-basket-store"],
    },
    {
      id: "events",
      label: "Event channel",
      pieces: { ...shellRow, channel: side },
      regions: { shell },
      arrows: [...oneShellArrows, "e-seats-channel", "e-channel-basket"],
    },
    {
      id: "shells",
      label: "Two shells",
      pieces: {
        browser: { x: 40, y: 4, w: 140, h: 32 },
        manifest: { x: 290, y: 4, w: 140, h: 62 },
        idp: { x: 545, y: 4, w: 150, h: 32 },
        router: { x: 35, y: 112, w: 140, h: 46 },
        session: { x: 195, y: 112, w: 140, h: 46 },
        orouter: { x: 385, y: 112, w: 140, h: 46 },
        osession: { x: 545, y: 112, w: 140, h: 46 },
        seats: { x: 215, y: 270, w: 140, h: 46 },
        checkout: { x: 465, y: 270, w: 140, h: 46 },
        account: { x: 35, y: 390, w: 140, h: 46 },
        api: { x: 215, y: 500, w: 140, h: 46 },
      },
      regions: {
        shell: { x: 20, y: 76, w: 330, h: 104 },
        office: { x: 365, y: 76, w: 335, h: 104, label: "end" },
      },
      subs: { router: "customer routes", session: "customer sign-in" },
      arrowLabels: { "c-browser-orouter": "", "c-osession-idp": "" },
      arrows: [
        "c-browser-router",
        "c-router-manifest",
        "c-router-seats",
        "c-router-checkout",
        "c-router-account",
        "c-browser-orouter",
        "c-orouter-manifest",
        "c-orouter-seats",
        "c-orouter-checkout",
        "c-seats-orouter",
        "c-seats-osession",
        "c-osession-idp",
        "c-seats-api",
      ],
    },
  ],
  scenarios: [
    { id: "open", label: "Open a seat link", tone: "read" },
    { id: "hold", label: "Hold a seat", tone: "write" },
    { id: "checkout", label: "Go to checkout", tone: "read" },
    { id: "fail", label: "Open the account", tone: "fail" },
  ],
  sections: [
    {
      id: "url-state",
      title: "The URL as shared state",
      variant: "url",
      focus: ["browser", "router", "c-browser-router"],
      play: "open",
      body: [
        "The URL is the only state that every part can read and no part owns. Whatever has to survive a reload, a shared link or the back button goes into it, such as the performance being viewed or the seats being paid for. A part that keeps that kind of state in memory loses it on reload, and no other part can ask for it.",
        "The [[router|router]] in the shell owns the top-level routes. It maps a path prefix to a part, so everything under one prefix belongs to the seat picker and everything under another to checkout, and it knows no route below a prefix. A deep link works because the shell picks the part from the prefix, looks up where its code lives in a [[manifest|manifest]], loads it and hands it the rest of the path.",
      ],
    },
    {
      id: "below-the-prefix",
      title: "Routes below the prefix",
      variant: "url",
      focus: ["router", "seats", "c-router-seats"],
      body: [
        "Each part runs its own router for the paths below its prefix, configured with the base path the shell gives it. The [[seats|seat picker]] moves between its own views without involving the shell, as long as its links stay inside its prefix.",
        "Two routers then share one history. The browser fires a popstate event only on back and forward, not when code calls pushState, so a part that pushes a URL through its own router leaves the shell's router unaware of the change. The single-spa orchestrator wraps pushState and replaceState and fires popstate after them, so every router reads the new URL. The Navigation API, available in all major browsers since January 2026, fires a currententrychange event for every same-document URL change, including pushState, which gives the shell one place to listen without patching.",
      ],
    },
    {
      id: "navigating",
      title: "Navigating to another part",
      variant: "url",
      focus: ["seats", "c-seats-router", "router", "checkout"],
      play: "checkout",
      body: [
        "A part that sends the user to another part changes the URL and leaves the rest to the shell. The [[c-seats-router|seat picker asks the shell to navigate]], and the shell pushes the new URL, unmounts the seat picker and mounts [[checkout|checkout]], which reads what it needs from its own part of the path.",
        "Importing the checkout's code into the seat picker would either bundle one team's release into another's or tie their versions together at runtime, and the shell would no longer know what is on the page. Plain links between parts also work if the shell intercepts clicks on links to its own origin. Without interception each link is a full page load, which is how Next.js multi-zones move between zones by design.",
      ],
    },
    {
      id: "mount-contract",
      title: "The mount contract",
      variant: "url",
      focus: ["router", "seats", "c-router-seats", "session"],
      body: [
        "A part exposes two functions, mount and unmount, and the shell calls them. Mount receives an element to render into and everything the part may use from its host: the base path, a function to navigate, a function that returns a token for the signed-in user, and a function to publish messages. Unmount removes everything mount created, including listeners on window and timers, because the page keeps running and the next part mounts into it.",
        "Anything a part reads outside this contract, such as a global the shell happens to set or the full path in the address bar, is a dependency the shell doesn't know it has to keep. The single-spa orchestrator calls the same lifecycles bootstrap, mount and unmount and passes custom props to each, and the React bridge in Module Federation passes the host's base path to a remote app's router.",
      ],
      snippet: {
        lang: "ts",
        code: `type Destination =
  | { to: "seats"; performance: string }
  | { to: "checkout"; hold: string };

type Message = {
  type: "seat-held";
  version: 1;
  hold: string;
  seat: string;
};

interface MountProps {
  element: HTMLElement;
  basePath: string;
  navigate(destination: Destination): void;
  getToken(): Promise<string>;
  publish(message: Message): void;
}

interface Part {
  mount(props: MountProps): Promise<void>;
  unmount(): Promise<void>;
}`,
      },
    },
    {
      id: "sign-in",
      title: "Sign-in held by the shell",
      variant: "url",
      focus: ["session", "c-session-idp", "c-seats-session", "c-basket-session"],
      play: "open",
      body: [
        "The shell signs the user in once and keeps the [[session|session]]. Parts get a function that returns a current access token, never the token itself, because access tokens are short-lived and a part that copied one at mount fails once it expires. After a page load the token held in memory is gone, so the first calls from the seat picker and the [[basket|basket]] both need a new one.",
        "The session [[c-session-idp|refreshes once]] and every caller waits for that one result. If each part refreshed on its own, the requests would race, and under refresh token rotation (RFC 9700) a refresh token presented a second time makes the identity provider revoke the active one, which signs the user out. RFC 10017, OAuth 2.0 for Browser-Based Applications, recommends a backend for frontend instead, which keeps the tokens on a server and gives the browser a session cookie. The parts then call through that backend, and the token function drops out of the contract.",
      ],
    },
    {
      id: "without-messages",
      title: "Changes without messages",
      variant: "url",
      focus: ["seats", "basket", "c-seats-api", "c-basket-api"],
      play: "hold",
      body: [
        "A hold is a seat reserved for a few minutes while the customer pays. The seat picker places it, and the basket in the header has to show it. With only the URL in common, the basket learns about the hold when it asks the backend again, and a hold doesn't change the URL, so the count stays out of date until the next route change makes the basket refetch.",
        "Refetching on every route change costs a request per navigation and still leaves the header wrong in between, and polling narrows that gap at the cost of more requests.",
      ],
    },
    {
      id: "shared-store",
      title: "A shared store",
      variant: "store",
      focus: ["store", "c-seats-store", "c-basket-store"],
      play: "hold",
      body: [
        "A [[store|shared store]], one state object that every part imports, is the shortest way to share the hold, with the seat picker writing it and the basket reading it. The shape of the state then becomes a contract between teams that deploy separately, and nothing checks it. When a release of the seat picker moves its holds to a different key, the basket keeps reading the old one and shows an empty basket, with no build error anywhere, because the two were never built together.",
        "The store library also has to be loaded once for the whole page, so no part can upgrade it on its own, and every part can read and write everything in it. Values the shell owns and the parts only read, such as the signed-in user or the locale, travel better through the mount contract.",
      ],
    },
    {
      id: "messages",
      title: "Messages between parts",
      variant: "events",
      focus: ["channel", "e-seats-channel", "e-channel-basket", "basket"],
      play: "hold",
      body: [
        "An [[channel|event channel]] lets a part publish a message by type and any other part subscribe to that type. The seat picker publishes a seat-held message and the basket subscribes to it. Neither knows the other exists, and the message type and its fields are all they share, so the seat picker can reorganise its own state without the basket noticing.",
        "The plainest channel is a custom event dispatched on window, which any part can listen to without a library. A small typed channel provided by the shell adds a version to each message type, so a change to the fields becomes a new version that subscribers move to when they are ready. Dispatch is synchronous and nothing is stored, so a part mounted after a message never sees it. State a part needs after a reload or a late mount belongs in the URL or comes from the backend, and a message only says that it changed.",
      ],
    },
    {
      id: "failure",
      title: "When a part fails",
      variant: "url",
      focus: ["account", "router", "c-router-account", "basket"],
      play: "fail",
      body: [
        "A part can fail to load, because of the network or a release that updated the manifest before its files were uploaded, it can throw in mount, or it can throw later while rendering. The shell catches errors and timeouts while it loads and mounts each part, and on failure renders a fallback in that part's slot, such as a message with a retry. The header, the basket and any other mounted part keep working, because each part has its own root and none of them waits for another.",
        "Errors after mount are the part's to catch. Each part wraps its root in its framework's error boundary, which in React covers rendering but not event handlers or asynchronous code, so those need their own handling. The single-spa orchestrator marks a part that throws in a lifecycle as broken, skips it from then on and keeps the others running. Parts on one page still share one JavaScript realm, so a part that changes a global, a built-in prototype or global CSS can break the others, and only an iframe isolates that.",
      ],
    },
    {
      id: "two-shells",
      title: "A part in more than one shell",
      variant: "shells",
      focus: ["office", "seats", "checkout", "c-orouter-seats"],
      play: "open",
      body: [
        "The [[office|box office]], the app staff use at the venue counter, is a second shell that hosts the same seat picker and checkout under its own routes, with staff sign-in and no basket. Both shells load the same releases of those parts, so a part may not assume which shell it is in.",
        "That rules out absolute paths, links built from one shell's routes, reading the address bar beyond the base path and globals that only one shell sets. Navigation goes to a named destination, such as checkout for a hold, and each shell turns it into its own URL. A message published where nothing subscribes is dropped, which is the right outcome for a hold placed at the counter. With several shells running different sets of the same parts, I'd keep the contract identical in every shell and treat anything a part reads outside it as a bug.",
      ],
    },
  ],
  compare: {
    title: "Side by side",
    rows: [
      {
        label: "Parts share, besides the URL",
        values: {
          url: "Nothing",
          store: "The state's shape and the store library",
          events: "Message types",
          shells: "Message types and named destinations",
        },
      },
      {
        label: "Basket after a hold",
        values: {
          url: "Old count until the next route change",
          store: "Right only while both releases agree on the shape",
          events: "Updated from the message",
          shells: "No basket, the message is dropped",
        },
      },
      {
        label: "Seat picker reorganises its state",
        values: {
          url: "Nothing else notices",
          store: "Readers break at runtime",
          events: "Nothing else notices",
          shells: "Nothing else notices",
        },
      },
      {
        label: "Added moving parts",
        values: {
          url: "None",
          store: "A store library loaded once for the page",
          events: "A channel provided by the shell",
          shells: "A second shell with its own routes and sign-in",
        },
      },
    ],
  },
  related: [
    { label: "Microfrontends", href: "/blueprints/microfrontends/" },
    { label: "Composing microfrontends", href: "/blueprints/microfrontend-composition/" },
    { label: "Shared dependencies in microfrontends", href: "/blueprints/microfrontend-dependencies/" },
  ],
};
