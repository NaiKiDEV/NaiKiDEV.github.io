export type VariantId = "url" | "store" | "events" | "shells";
export type PartName = "seats" | "checkout" | "account" | "basket";
export type Destination = { to: "seats"; performance: string } | { to: "checkout"; hold: string } | { to: "account" };

export interface Release {
  readonly version: string;
  readonly file: string;
}

export interface Route {
  readonly prefix: string;
  readonly part: PartName;
}

export interface Match {
  readonly part: PartName;
  readonly base: string;
  readonly rest: string;
}

export interface Hold {
  readonly id: string;
  readonly seat: string;
  readonly user: string;
}

export interface SeatHeld {
  readonly type: "seat-held";
  readonly version: 1;
  readonly hold: string;
  readonly seat: string;
}

interface ShellDef {
  readonly id: "customer" | "office";
  readonly user: string;
  readonly enter: string;
  readonly lookup: string;
  readonly refresh: string;
  readonly navigate: string;
  readonly routes: readonly Route[];
  readonly href: (to: Destination) => string | null;
  readonly mount: Partial<Record<PartName, string>>;
  readonly token: Partial<Record<PartName, string>>;
  readonly header: boolean;
}

export const PERFORMANCE = "p12";
export const SEATS: readonly string[] = ["B7", "B8", "B9", "B10", "C4", "C5", "C6", "C7"];
export const NAMES: Readonly<Record<PartName, string>> = { seats: "Seats", checkout: "Checkout", account: "Account", basket: "Basket" };

const PUBLISHED: Readonly<Record<PartName, Release>> = {
  seats: { version: "2.0.0", file: "seats.4f1c.js" },
  checkout: { version: "1.6.2", file: "checkout.7a0d.js" },
  account: { version: "3.1.0", file: "account.9be2.js" },
  basket: { version: "1.2.0", file: "basket.c3e8.js" },
};
const UPLOADED = ["seats.4f1c.js", "checkout.7a0d.js", "basket.c3e8.js", "account.51aa.js"];

export const CUSTOMER: ShellDef = {
  id: "customer",
  user: "customer",
  enter: "c-browser-router",
  lookup: "c-router-manifest",
  refresh: "c-session-idp",
  navigate: "c-seats-router",
  routes: [
    { prefix: "/seats/", part: "seats" },
    { prefix: "/checkout/", part: "checkout" },
    { prefix: "/account/", part: "account" },
  ],
  href: (d) => (d.to === "seats" ? `/seats/${d.performance}` : d.to === "checkout" ? `/checkout/${d.hold}` : "/account/"),
  mount: { seats: "c-router-seats", checkout: "c-router-checkout", account: "c-router-account" },
  token: { seats: "c-seats-session", basket: "c-basket-session" },
  header: true,
};

const OFFICE: ShellDef = {
  id: "office",
  user: "staff",
  enter: "c-browser-orouter",
  lookup: "c-orouter-manifest",
  refresh: "c-osession-idp",
  navigate: "c-seats-orouter",
  routes: [
    { prefix: "/sell/", part: "seats" },
    { prefix: "/pay/", part: "checkout" },
  ],
  href: (d) => (d.to === "seats" ? `/sell/${d.performance}` : d.to === "checkout" ? `/pay/${d.hold}` : null),
  mount: { seats: "c-orouter-seats", checkout: "c-orouter-checkout" },
  token: { seats: "c-seats-osession" },
  header: false,
};

export function match(routes: readonly Route[], path: string): Match | null {
  let best: Route | null = null;
  for (const r of routes) {
    if (path.startsWith(r.prefix) && (!best || r.prefix.length > best.prefix.length)) best = r;
  }
  return best ? { part: best.part, base: best.prefix, rest: path.slice(best.prefix.length) } : null;
}

class IdentityProvider {
  issued = 0;

  issue(user: string, n: number): string {
    this.issued += 1;
    return `${user}.${n}`;
  }
}

export class Session {
  token: string | null = null;
  asks = 0;
  refreshes = 0;
  private pending: Promise<string> | null = null;

  constructor(
    readonly user: string,
    private readonly idp: IdentityProvider,
  ) {}

  get refreshing(): boolean {
    return this.pending !== null;
  }

  get(refresh: (issue: () => string) => Promise<string>): Promise<string> {
    this.asks += 1;
    if (this.token) return Promise.resolve(this.token);
    if (!this.pending) {
      this.pending = refresh(() => this.idp.issue(this.user, this.refreshes + 1))
        .then((token) => {
          this.refreshes += 1;
          this.token = token;
          return token;
        })
        .finally(() => {
          this.pending = null;
        });
    }
    return this.pending;
  }
}

export class Channel {
  readonly subscribers: { readonly name: PartName; readonly type: SeatHeld["type"]; readonly fn: (m: SeatHeld) => void }[] = [];
  last: { readonly message: SeatHeld; readonly heard: number } | null = null;

  subscribe(name: PartName, type: SeatHeld["type"], fn: (m: SeatHeld) => void): void {
    this.subscribers.push({ name, type, fn });
  }

  publish(message: SeatHeld): (() => void)[] {
    const heard = this.subscribers.filter((s) => s.type === message.type);
    this.last = { message, heard: heard.length };
    return heard.map((s) => () => s.fn(message));
  }
}

export class TicketsApi {
  readonly holds: Hold[] = [];
  private next = 1;

  private userOf(token: string): string {
    const user = token.split(".")[0];
    if (!user) throw new Error("no token");
    return user;
  }

  hold(token: string): Hold {
    const seat = SEATS.find((s) => !this.holderOf(s));
    if (!seat) throw new Error("sold out");
    const h = { id: `h${this.next++}`, seat, user: this.userOf(token) };
    this.holds.push(h);
    return h;
  }

  holderOf(seat: string): string | undefined {
    return this.holds.find((h) => h.seat === seat)?.user;
  }

  basket(token: string): string[] {
    const user = this.userOf(token);
    return this.holds.filter((h) => h.user === user).map((h) => h.seat);
  }

  seatMap(): SeatMap {
    return new Map(this.holds.map((h) => [h.seat, h.user]));
  }

  free(): number {
    return SEATS.length - this.holds.length;
  }
}

export type SeatMap = ReadonlyMap<string, string>;

interface Store {
  cart?: { seats?: readonly string[] };
  seats?: { holds?: readonly string[] };
}

export class ShellState {
  path = "";
  route: Match | null = null;
  main: Match | null = null;
  missing: PartName | null = null;
  failed: PartName | null = null;
  manifest: Readonly<Record<PartName, Release>> | null = null;
  map: SeatMap | null = null;
  basket: readonly string[] | null = null;
  readonly session: Session;
  readonly channel = new Channel();
  readonly store: Store = {};
  readonly loaded = new Set<PartName>();
  readonly held: Hold[] = [];

  constructor(
    readonly def: ShellDef,
    idp: IdentityProvider,
  ) {
    this.session = new Session(def.user, idp);
  }
}

export class World {
  readonly manifest = PUBLISHED;
  readonly cdn: ReadonlySet<string> = new Set(UPLOADED);
  readonly idp = new IdentityProvider();
  readonly api = new TicketsApi();
  readonly customer = new ShellState(CUSTOMER, this.idp);
  readonly office = new ShellState(OFFICE, this.idp);

  constructor(readonly variant: VariantId) {}

  stale(s: ShellState): boolean {
    return s.basket !== null && s.session.token !== null && this.api.basket(s.session.token).join() !== s.basket.join();
  }
}
