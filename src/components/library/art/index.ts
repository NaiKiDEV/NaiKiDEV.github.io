import { blueprints } from "./blueprints.ts";
import { cutaways } from "./cutaways.ts";
import { pages } from "./pages.ts";

export const ART: Readonly<Record<string, string>> = { ...blueprints, ...cutaways, ...pages };
