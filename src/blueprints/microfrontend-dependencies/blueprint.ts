import { along } from "../microfrontends/layout";
import type { Blueprint, Box, Route } from "../kit/types";

type Three = Record<"shell" | "seats" | "checkout", Box>;

const row = (y: number, h: number): Three => ({
  shell: { x: 0, y, w: 208, h },
  seats: { x: 256, y, w: 208, h },
  checkout: { x: 512, y, w: 208, h },
});
const middle = (y: number, h: number): Box => ({ x: 140, y, w: 440, h });
const copies = (r: Three): Record<string, Box> => ({ "fw-shell": r.shell, "fw-seats": r.seats, "fw-checkout": r.checkout });

const sharedPieces = { browser: middle(0, 193), ...row(227, 84), scope: middle(345, 124), ...copies(row(503, 67)) };

const LEFT = 190;
const CENTRE = 360;
const RIGHT = 530;
const at = (from: Box, to: Box, x: number): Route => along({ ...from, y: 0 }, { ...to, y: 1 }, x);
const build = row(0, 0);
const spine = middle(0, 0);

const sharedArrows = [
  "c-browser-shell",
  "c-shell-seats",
  "c-shell-checkout",
  "c-shell-scope",
  "c-seats-scope",
  "c-checkout-scope",
  "c-scope-fwshell",
  "c-scope-fwseats",
  "c-scope-fwcheckout",
];

export const blueprint: Blueprint = {
  slug: "microfrontend-dependencies",
  title: "Shared dependencies in microfrontends",
  summary: "How separately deployed parts of a frontend share libraries such as the UI framework, and what happens when their versions disagree.",
  topics: ["structure"],
  order: 14,
  size: { w: 720, h: 570 },
  intro: [
    "Microfrontends split one frontend into parts, also called remotes or micro apps, that are built and deployed separately and put together on one page by a shell. A shared dependency is a library that several parts import, such as the UI framework, a router or a component library. Each part can bundle its own copy, or the parts can agree on one copy that loads once per page. The variants differ in where that agreement is made: nowhere, in a share scope that compares version ranges when the page loads, in a share scope that allows a single version, or in an import map.",
    "The examples use the frontend of a ticket-sales venue, where a shell loads a seat picker and a checkout, all three built on React.",
  ],
  pieces: [
    { id: "browser", label: "Browser", sheet: true },
    { id: "shell", label: "Shell", sheet: true },
    { id: "seats", label: "Seats", sheet: true },
    { id: "checkout", label: "Checkout", sheet: true },
    { id: "scope", label: "Share scope", sheet: true },
    { id: "map", label: "Import map", sheet: true },
    { id: "cdn", label: "CDN", shape: "store", sheet: true },
    { id: "fw-shell", label: "React, Shell's copy", sheet: true },
    { id: "fw-seats", label: "React, Seats' copy", sheet: true },
    { id: "fw-checkout", label: "React, Checkout's copy", sheet: true },
  ],
  regions: [],
  arrows: [
    { id: "c-browser-shell", from: "browser", to: "shell", kind: "call", route: at(spine, build.shell, 156) },
    { id: "c-shell-seats", from: "shell", to: "seats", kind: "call", route: { out: "right", in: "left", mid: 0 } },
    { id: "c-shell-checkout", from: "shell", to: "checkout", kind: "call", route: { out: "top", in: "top", outAt: 188 / 208 } },
    { id: "c-shell-fwshell", from: "shell", to: "fw-shell", kind: "call", route: { out: "bottom", in: "top" } },
    { id: "c-seats-fwseats", from: "seats", to: "fw-seats", kind: "call", route: { out: "bottom", in: "top" } },
    { id: "c-checkout-fwcheckout", from: "checkout", to: "fw-checkout", kind: "call", route: { out: "bottom", in: "top" } },
    { id: "c-shell-scope", from: "shell", to: "scope", kind: "call", route: at(build.shell, spine, LEFT) },
    { id: "c-seats-scope", from: "seats", to: "scope", kind: "call", route: at(build.seats, spine, CENTRE) },
    { id: "c-checkout-scope", from: "checkout", to: "scope", kind: "call", route: at(build.checkout, spine, RIGHT) },
    { id: "c-scope-fwshell", from: "scope", to: "fw-shell", kind: "call", route: at(spine, build.shell, LEFT) },
    { id: "c-scope-fwseats", from: "scope", to: "fw-seats", kind: "call", route: at(spine, build.seats, CENTRE) },
    { id: "c-scope-fwcheckout", from: "scope", to: "fw-checkout", kind: "call", route: at(spine, build.checkout, RIGHT) },
    { id: "c-shell-map", from: "shell", to: "map", kind: "call", route: at(build.shell, spine, LEFT) },
    { id: "c-seats-map", from: "seats", to: "map", kind: "call", route: at(build.seats, spine, CENTRE) },
    { id: "c-checkout-map", from: "checkout", to: "map", kind: "call", route: at(build.checkout, spine, RIGHT) },
    { id: "c-map-cdn", from: "map", to: "cdn", kind: "call", route: { out: "bottom", in: "top" } },
  ],
  variants: [
    {
      id: "own",
      label: "Own copies",
      pieces: { browser: middle(0, 300), ...row(352, 84), ...copies(row(503, 67)) },
      regions: {},
      arrows: ["c-browser-shell", "c-shell-seats", "c-shell-checkout", "c-shell-fwshell", "c-seats-fwseats", "c-checkout-fwcheckout"],
    },
    {
      id: "shared",
      label: "Share scope",
      pieces: sharedPieces,
      regions: {},
      arrows: sharedArrows,
    },
    {
      id: "singleton",
      label: "Singleton",
      pieces: sharedPieces,
      regions: {},
      labels: { scope: "Share scope, one version" },
      arrows: sharedArrows,
    },
    {
      id: "importmap",
      label: "Import map",
      pieces: { browser: middle(0, 193), ...row(227, 69), map: middle(330, 84), cdn: middle(448, 122) },
      regions: {},
      arrows: ["c-browser-shell", "c-shell-seats", "c-shell-checkout", "c-shell-map", "c-seats-map", "c-checkout-map", "c-map-cdn"],
    },
  ],
  scenarios: [
    { id: "load", label: "Load the page", tone: "read" },
    { id: "seats19", label: "Seats moves to React 19", tone: "write" },
    { id: "shell19", label: "Shell moves to React 19", tone: "write" },
  ],
  sections: [
    {
      id: "own-copies",
      title: "A copy in every part",
      variant: "own",
      focus: ["fw-shell", "fw-seats", "fw-checkout"],
      play: "load",
      body: [
        "Without sharing, each part's build includes every library it imports. [[fw-shell,fw-seats,fw-checkout|Each copy]] is downloaded, parsed and kept in memory separately, even when two parts use the same version, because the copies come from different files and the browser treats them as different modules.",
        "In exchange, every part runs the exact versions it was built and tested with, and upgrades a library without coordinating with the other parts. For a small library that holds no state, such as a date formatter, the duplicate bytes cost little and bundling keeps the part independent.",
      ],
    },
    {
      id: "two-copies",
      title: "Two copies of a framework",
      variant: "own",
      focus: ["shell", "seats", "fw-shell", "fw-seats"],
      body: [
        "A UI framework keeps state inside its module, such as which component is rendering at the moment. With two copies, a component that takes its hooks from [[fw-seats|the seat picker's copy]] can't be rendered inside a tree that [[fw-shell|the shell's copy]] renders, because the copy it calls has no record of that render. React lists a duplicate copy of React as one of the causes of its invalid hook call warning.",
        "Separate copies still work when each part renders into its own root element and gets what it needs, such as the signed-in user, from the values the shell passes when it mounts the part. A theme, a router or a store from the shell's tree doesn't reach a separate root, so each has to cross that boundary explicitly.",
      ],
    },
    {
      id: "share-scope",
      title: "A share scope",
      variant: "shared",
      focus: ["scope", "fw-shell"],
      play: "load",
      body: [
        "Module Federation, built into webpack 5 and continued as Module Federation 2.0 for Rspack, Vite and other bundlers, shares libraries through a [[scope|share scope]]: a registry on the page that lists, for each shared library, the versions the loaded builds provide. When the page starts, the shell and each part register the version they bundle. Each one then asks the scope for the library with a version range instead of importing its own copy.",
        "The scope answers with the highest registered version inside the range, so parts that accept the same range end up on one copy, loaded once from whichever build provided it. Each part still deploys its own copy, but the browser downloads only the copies the scope picks.",
        "The choice depends on which versions are registered when a part asks. By default the runtime loads every part's entry file at startup, so all versions are known before the first choice. The alternative strategy reuses whatever is already loaded and loads parts only when they are needed, which keeps a part that is down from affecting startup.",
      ],
    },
    {
      id: "ranges",
      title: "Version ranges",
      variant: "shared",
      focus: ["seats", "checkout", "scope"],
      body: [
        "Each part states the versions it accepts as a semver range, by default the range in its package.json. A caret range such as ^18.2.0 accepts any later minor or patch release within major 18, and a tilde range such as ~18.2.0 accepts patch releases only. Below 1.0.0 the caret is narrower: ^0.4.1 accepts 0.4.1 and later 0.4 releases, and nothing from 0.5.0 on.",
        "A range relies on the library following semver. When a minor release breaks something, every part whose range accepts it gets the break as soon as any build on the page provides it, without having been rebuilt or tested against it. A part hosted by more than one shell, such as a seat picker that also runs in the staff app at the box office, gets whatever each shell provides, so its ranges have to hold against both.",
      ],
    },
    {
      id: "no-fit",
      title: "When no version fits",
      variant: "shared",
      focus: ["seats", "fw-seats", "c-scope-fwseats"],
      play: "seats19",
      body: [
        "When a part moves to a new major version ahead of the others, nothing the others provide satisfies its range. A part that bundles its own copy falls back to [[fw-seats|that copy]], while the rest keep sharing theirs. Nothing fails, but the page holds two copies of the library, with the duplicate bytes and the separate module state that come with them.",
        "A part can also be built without a copy of its own, relying on the shell to provide the library. That part has nothing to fall back to. With a strict version it fails to load, and without one it logs a warning and uses whatever version the scope has.",
      ],
    },
    {
      id: "singletons",
      title: "Singletons and strict versions",
      variant: "singleton",
      focus: ["scope", "shell", "checkout"],
      play: "seats19",
      body: [
        "A library marked as a singleton gets one version for the whole page. The scope picks the version that is already loaded, or else the highest one registered, and every part uses it. A part whose range doesn't include that version logs a warning and runs on it anyway, so one part moving to a new major can move [[shell|the shell]] onto a version it was never built against.",
        "With a strict version, the same mismatch throws when the part loads. [[checkout|The checkout]] then fails to start and the shell shows a fallback in its place, which makes the incompatibility visible on the first load instead of as a bug in a running page. The framework, its renderer and libraries that hold page-wide state belong in this group, because a second copy of them breaks the state they share.",
      ],
      snippet: {
        lang: "js",
        code: `new ModuleFederationPlugin({
  name: "checkout",
  exposes: { "./mount": "./src/mount" },
  shared: {
    react: {
      singleton: true,
      strictVersion: true,
      requiredVersion: "^18.3.0",
    },
  },
});`,
      },
    },
    {
      id: "bootstrap",
      title: "Eager loading and the bootstrap boundary",
      variant: "shared",
      focus: ["shell", "scope", "c-shell-scope"],
      body: [
        "Choosing a shared version is asynchronous: the runtime has to collect what every build provides and fetch the chosen copy before any code uses it. An entry file that imports a shared library at the top level runs before that has happened, and Module Federation stops it with the error \"Shared module is not available for eager consumption\".",
        "The usual fix is an asynchronous boundary. The entry file does nothing except import the rest of the app dynamically, and the runtime negotiates shared versions while that import loads. The other option marks the library as eager, which puts it into the entry file so it is available at once. An eager copy is downloaded on every load whether the scope picks it or not, so the webpack documentation recommends providing a library eagerly in one place only, such as the shell.",
      ],
    },
    {
      id: "import-maps",
      title: "Import maps",
      variant: "importmap",
      focus: ["map", "cdn"],
      play: "load",
      body: [
        "An [[map|import map]] is a JSON block in the page that tells the browser which URL a bare module name such as react resolves to. Every module that imports the name gets the same URL, and the browser loads and evaluates each URL once, so all of them share one instance of the library. Import maps have worked in all major browsers since March 2023, and Native Federation builds microfrontends on them and on ES modules.",
        "Every shared library has to be served as an ES module from its own URL on the [[cdn|CDN]], and the map has to be in the page before the first module that uses it loads. Browsers merge several maps, but a name that has already been resolved keeps its first URL.",
      ],
    },
    {
      id: "map-versions",
      title: "Versions in an import map",
      variant: "importmap",
      focus: ["map", "seats", "c-seats-map"],
      play: "seats19",
      body: [
        "The map holds one URL per name, and the browser follows it without checking versions. The check happens in whatever writes the map: a deployment step that updates a map file each time a part ships, as single-spa's import map deployer does, or code in the shell that builds the map at startup from metadata each part publishes, as Native Federation does.",
        "A part whose range the shared version doesn't satisfy can get its own entry under the map's scopes, which apply only to modules loaded from a given URL prefix. [[seats|That part]] then imports a second copy and the others keep the shared one. A singleton has to be enforced by the same code, for example by refusing to write a map that needs a second copy of the framework.",
      ],
    },
    {
      id: "design-system",
      title: "A shared component library",
      variant: "singleton",
      focus: ["scope"],
      body: [
        "A design system's component library can be shared like the framework or bundled by each part. Shared, the page renders one version, so buttons and dialogs look the same across parts, and a new release reaches every part whose range accepts it without that part being rebuilt. Each part also runs components it was never tested with, and a faulty minor release shows up in every part at once.",
        "Bundled, each part ships the version it was tested against, and the page shows a mix of versions until every part has upgraded. Two versions on one page can also clash through global styles, because class names, custom properties and resets from both apply to the whole document. Prefixing class names with the major version is one way to keep them apart.",
      ],
    },
    {
      id: "types",
      title: "Sharing types",
      variant: "shared",
      focus: ["shell", "seats", "c-shell-seats"],
      body: [
        "Types exist only at build time, so sharing them is a separate question from sharing code. One option is a versioned package holding the contract types, such as what the shell passes when it mounts a part, that the shell and the parts depend on. Module Federation 2.0 can instead generate the types of what a part exposes during that part's build and download them into the shell's project.",
        "Either way the shell is compiled against one version of a part and runs against whichever version is deployed. The mount boundary therefore still checks what it receives at runtime, and changes to the contract stay additive, so a shell and a part deployed in either order still work together.",
      ],
    },
    {
      id: "what-to-share",
      title: "What to share",
      variant: "singleton",
      focus: [],
      body: [
        "Each shared library couples the releases of the parts that use it, and that coupling is the cost to weigh against the bytes saved. I'd keep the shared list to the framework, its renderer and the libraries that hold page-wide state, as singletons, and let each part bundle the rest.",
        "Import maps suit builds that already emit ES modules. They share through the browser's own module loading, and the version check moves into whatever writes the map. Own copies everywhere suit parts that each render into their own root and share nothing through the framework.",
      ],
    },
  ],
  compare: {
    title: "Side by side",
    rows: [
      {
        label: "Copies of the framework",
        values: { own: "One per part", shared: "One per version picked", singleton: "One", importmap: "One per URL in the map" },
      },
      {
        label: "A part needs a newer major",
        values: { own: "Nothing to check", shared: "It loads its own copy", singleton: "Others warn, or fail if strict", importmap: "A scoped entry with its own URL" },
      },
      {
        label: "Versions are checked",
        values: { own: "Never", shared: "When the page loads", singleton: "When the page loads", importmap: "When the map is written" },
      },
      {
        label: "Needs",
        values: { own: "Nothing", shared: "A bundler runtime", singleton: "A bundler runtime", importmap: "ES modules at stable URLs" },
      },
      {
        label: "Fits",
        values: { own: "Small stateless libraries", shared: "Libraries without page-wide state", singleton: "Frameworks and page-wide state", importmap: "Builds that emit ES modules" },
      },
    ],
  },
  related: [
    { label: "Microfrontends", href: "/blueprints/microfrontends/" },
    { label: "Composing microfrontends", href: "/blueprints/microfrontend-composition/" },
    { label: "Routing and communication between microfrontends", href: "/blueprints/microfrontend-routing/" },
  ],
};
