import type { Blueprint } from "../kit/types";

const checkout = { x: 285, y: 24, w: 150, h: 46 };
const order = { x: 285, y: 480, w: 150, h: 54 };

export const blueprint: Blueprint = {
  slug: "composition",
  title: "Composition and inheritance",
  summary: "How a class adds behaviour through a subclass, a wrapper or a part it calls, and why I build on composition.",
  topics: ["structure"],
  order: 11,
  size: { w: 720, h: 600 },
  intro: [
    "Inheritance and composition are the two ways a class in an object-oriented language reuses the behaviour of another. A subclass inherits the code of its base class and overrides the methods it changes. A composed class holds other objects and calls them through their interfaces, so it depends only on what those interfaces promise. The authors of Design Patterns (1994) recommend favouring composition, because a subclass depends on how its base class is implemented and its combination of behaviour is fixed when the code is written. The variants differ in where an added rule lives: in a subclass, in a wrapper that forwards to the original object, or in a part that the class calls.",
    "The example is an order for seats, where an online order accepts at most 6 seats and members pay 10% less.",
  ],
  pieces: [
    { id: "checkout", label: "Checkout", sub: "application service" },
    { id: "onlineMember", label: "Online member order", sub: "6 seats, 10% off" },
    { id: "online", label: "Online order", sub: "at most 6 seats" },
    { id: "member", label: "Member order", sub: "10% off" },
    { id: "order", label: "Order", sub: "base class", shape: "core" },
    { id: "rule", label: "Seat rule", sub: "interface", shape: "port" },
    { id: "pricing", label: "Pricing", sub: "interface", shape: "port" },
    { id: "standard", label: "Standard price", sub: "full price" },
  ],
  regions: [],
  arrows: [
    { id: "i-checkout-om", from: "checkout", to: "onlineMember", kind: "depends" },
    { id: "i-checkout-online", from: "checkout", to: "online", kind: "depends" },
    { id: "i-om-online", from: "onlineMember", to: "online", kind: "depends", label: "extends" },
    { id: "online-order", from: "online", to: "order", kind: "depends", label: "extends" },
    { id: "i-member-order", from: "member", to: "order", kind: "depends", label: "extends" },

    { id: "w-checkout-member", from: "checkout", to: "member", kind: "depends" },
    { id: "w-checkout-online", from: "checkout", to: "online", kind: "depends" },
    { id: "w-member-online", from: "member", to: "online", kind: "depends", label: "wraps" },

    { id: "p-checkout-order", from: "checkout", to: "order", kind: "depends" },
    { id: "p-order-rule", from: "order", to: "rule", kind: "depends" },
    { id: "p-order-pricing", from: "order", to: "pricing", kind: "depends" },
    { id: "p-limit-rule", from: "online", to: "rule", kind: "depends", label: "implements" },
    { id: "p-standard-pricing", from: "standard", to: "pricing", kind: "depends", label: "implements" },
    { id: "p-member-pricing", from: "member", to: "pricing", kind: "depends", label: "implements" },
  ],
  variants: [
    {
      id: "inherit",
      label: "Inheritance",
      pieces: {
        checkout,
        onlineMember: { x: 40, y: 180, w: 210, h: 50 },
        online: { x: 150, y: 330, w: 180, h: 50 },
        member: { x: 430, y: 330, w: 170, h: 50 },
        order,
      },
      regions: {},
      arrows: ["i-checkout-om", "i-checkout-online", "i-om-online", "online-order", "i-member-order"],
    },
    {
      id: "wrap",
      label: "Wrappers",
      pieces: {
        checkout,
        member: { x: 110, y: 175, w: 180, h: 50 },
        online: { x: 270, y: 330, w: 180, h: 50 },
        order,
      },
      regions: {},
      labels: { online: "Seat limit", member: "Member price" },
      subs: { order: "wrapped class" },
      arrowLabels: { "online-order": "wraps" },
      arrows: ["w-checkout-member", "w-checkout-online", "w-member-online", "online-order"],
    },
    {
      id: "parts",
      label: "Parts",
      pieces: {
        checkout,
        order: { x: 285, y: 180, w: 150, h: 54 },
        rule: { x: 80, y: 330, w: 170, h: 46 },
        pricing: { x: 470, y: 330, w: 170, h: 46 },
        online: { x: 80, y: 480, w: 170, h: 50 },
        standard: { x: 360, y: 480, w: 150, h: 50 },
        member: { x: 550, y: 480, w: 140, h: 50 },
      },
      regions: {},
      labels: { online: "Seat limit", member: "Member price" },
      subs: { order: "rules and pricing" },
      arrows: ["p-checkout-order", "p-order-rule", "p-order-pricing", "p-limit-rule", "p-standard-pricing", "p-member-pricing"],
    },
  ],
  scenarios: [
    { id: "four", label: "Member, four seats", tone: "write" },
    { id: "eight", label: "Eight seats", tone: "write" },
    { id: "change", label: "After Order changes", tone: "write" },
    { id: "join", label: "Joins as a member", tone: "event" },
  ],
  sections: [
    {
      id: "subclasses",
      title: "Subclasses",
      variant: "inherit",
      lens: "depends",
      focus: ["online", "member", "order"],
      body: [
        "[[online|Online order]] extends [[order|Order]] and overrides the method that adds a seat, so that it refuses a seat over the limit. [[member|Member order]] extends Order as well and overrides the total to apply the member discount. Each subclass gets the rest of Order without writing it, which is why a subclass is often the shortest way to add one rule to one class.",
        "At runtime a subclass and its base class are one object. Which class's code runs for a call is decided by the language on every call: the method of the most derived class that defines it. The behaviour of an Online order is the union of two classes, and reading Online order alone doesn't tell what it does.",
      ],
    },
    {
      id: "two-rules",
      title: "Two rules in one order",
      variant: "inherit",
      focus: ["onlineMember", "online", "member", "i-om-online"],
      play: "four",
      body: [
        "A member who buys online needs both rules. C#, Java and TypeScript allow one base class, so [[onlineMember|Online member order]] extends Online order to get the seat limit and copies the discount from Member order. Languages with multiple inheritance, such as C++ and Python, can extend both, and then need a rule for a method that both bases define.",
        "Every independent rule multiplies the classes. Two channels and two kinds of buyer need four classes, and a third rule with two cases, such as a premiere price, needs eight. The copied discount costs more than the class count: when the member discount changes, the change has to be made in two classes, and a missed copy charges online members the old price.",
      ],
    },
    {
      id: "self-use",
      title: "Calls from the base class into the subclass",
      variant: "inherit",
      focus: ["online", "order", "online-order"],
      play: "eight",
      body: [
        "Online order overrides only `add`, and the limit also holds for a batch because Order's `addAll` calls `add` for each seat. Calls a class makes to its own overridable methods are called self-use. They are an implementation detail of Order that its interface doesn't show, and Online order is correct only because of them. A batch over the limit is refused part way, with the seats up to the limit already in the order, because the subclass can only check one seat at a time.",
        "Overriding `addAll` as well would check the batch up front, but whether that is safe depends on the same detail. If the override did something that must happen once per seat, such as holding the seat on the seat map, Order's loop would run it a second time for every seat in the batch. Joshua Bloch shows this in Effective Java with a set that counts insertions and ends up counting each element twice. The subclass has to know how Order is written, which Design Patterns, citing Alan Snyder, describes as inheritance breaking encapsulation.",
      ],
      snippet: {
        lang: "ts",
        code: `class Order {
  readonly seats: Seat[] = [];

  add(seat: Seat): void {
    this.seats.push(seat);
  }

  addAll(seats: readonly Seat[]): void {
    for (const seat of seats) this.add(seat);
  }
}

class OnlineOrder extends Order {
  override add(seat: Seat): void {
    if (this.seats.length >= 6) throw new SeatLimitReached();
    super.add(seat);
  }
}`,
      },
    },
    {
      id: "fragile-base",
      title: "A change in the base class",
      variant: "inherit",
      focus: ["online", "order", "online-order"],
      play: "change",
      body: [
        "The author of Order changes `addAll` to append the batch in one step, so that a failure halfway can't leave half the seats in the order. Order still behaves as documented, its tests pass, and no signature changes. Online order is never asked about the batch, so a batch over the limit is accepted.",
        "This is the fragile base class problem: a change that is correct for the base class breaks a subclass its author may never have seen. A new method on Order that adds seats, such as one that moves the buyer to a block of seats, does the same, because the subclass inherits it without the limit. The risk grows with the number of subclasses and with the distance between the people who own them, and it is highest for a base class in a library.",
      ],
    },
    {
      id: "wrappers",
      title: "Wrappers",
      variant: "wrap",
      focus: ["online", "order", "online-order"],
      play: "change",
      body: [
        "A wrapper implements the same interface as the class it wraps, holds an instance of it, and forwards each call, adding its rule on the way. [[online|Seat limit]] checks a single seat and a batch against the limit before it forwards them to [[order|Order]]. [[checkout|Checkout]] sees only the interface, so it can't tell a wrapped order from a plain one. Design Patterns calls this the decorator pattern, and Bloch calls the class a wrapper or forwarding class.",
        "Order's calls to its own methods stay inside Order, and Seat limit depends only on what the interface promises. When `addAll` starts to append the batch in one step, Seat limit has already checked the batch, so a batch over the limit is refused before any seat is added. A new method on the interface doesn't compile until Seat limit implements it, so a new way to add seats can't skip the check unnoticed.",
      ],
    },
    {
      id: "stacking",
      title: "Stacking wrappers",
      variant: "wrap",
      focus: ["member", "online", "order"],
      play: "four",
      body: [
        "Wrappers combine without new classes. An online order for a member is [[member|Member price]] around [[online|Seat limit]] around [[order|Order]], put together when the order is created, and a guest's online order leaves out Member price. Each rule is written once, so a change to the member discount is made in one class.",
        "The order of the stack can matter. Member price takes its discount off whatever total the inner objects report, so a wrapper that adds a booking fee per seat gives a different total inside Member price than outside it. Whoever builds the stack decides that order, and the decision is easy to get wrong when stacks are built in several places.",
      ],
    },
    {
      id: "wrapper-cost",
      title: "What wrappers cost",
      variant: "wrap",
      focus: ["member", "online"],
      body: [
        "Every method of the interface needs a forwarding method in every wrapper, including the methods the wrapper doesn't change. Bloch puts the forwarding into one reusable forwarding class, so each wrapper extends it and overrides only what it changes. That brings back a base class, but one whose only job is forwarding, which keeps it stable.",
        "A wrapped object doesn't know about its wrappers. If Order passes a reference to itself to another object, for example to receive a callback, later calls through that reference reach the plain Order and skip Seat limit. Bloch calls this the self problem, after a paper by Henry Lieberman. A wrapper is also a different object from the one it wraps, so code that compares references or checks the concrete type sees the wrapper.",
      ],
    },
    {
      id: "parts",
      title: "Parts",
      variant: "parts",
      focus: ["order", "rule", "pricing"],
      play: "four",
      body: [
        "Order can instead be designed to take its rules as parts. It holds a list of [[rule|seat rules]] and one [[pricing|pricing]], both interfaces declared next to Order. Before it adds seats, Order asks every rule whether the batch may join the seats it already holds, and for a total it hands the sum of the seat prices to its pricing. [[online|Seat limit]] is a seat rule, and [[standard,member|Standard price and Member price]] are pricings. Design Patterns calls a replaceable algorithm like the pricing a strategy.",
        "An online order for a member is an Order with Seat limit and Member price, and a box office order has no rules. Each part is tested with plain values and no order: Seat limit takes the number of seats held and the number requested and answers yes or no. The calls to the parts are in Order's own code, so whoever changes how Order adds seats sees the rule check in the method they are changing.",
      ],
      snippet: {
        lang: "ts",
        code: `const online = new Order([new SeatLimit(6)], new StandardPrice());
const onlineMember = new Order([new SeatLimit(6)], new MemberPrice(10));
const boxOffice = new Order([], new StandardPrice());`,
      },
    },
    {
      id: "runtime",
      title: "Behaviour that changes during a checkout",
      variant: "parts",
      focus: ["order", "pricing", "standard", "member"],
      play: "join",
      body: [
        "A buyer who signs in as a member halfway through a checkout should pay the member price for the seats already chosen. An object's class is fixed when the object is created, so with subclasses Checkout has to create an Online member order, add the seats to it again and drop the old order, along with anything that refers to it, such as its order number. With parts, Order replaces Standard price with Member price and keeps its number and its seats.",
        "With wrappers, Checkout wraps the existing order in Member price and keeps the number too, but every reference to the order has to move to the outer wrapper, and taking a wrapper out of the middle of a stack means building the stack again. I use parts when a rule can change during the life of an object, and wrappers when the rules are fixed once it is created or when I can't change the class.",
      ],
    },
    {
      id: "cost",
      title: "What composition costs",
      variant: "parts",
      focus: ["checkout", "order"],
      body: [
        "Composition moves behaviour from the class into the code that builds it. Someone has to build each order with the right parts, in a factory or in the dependency container, and a reader who wants to know what an online order does has to find that place and then read each part. With a subclass, the behaviour is in two files that refer to each other.",
        "It also needs interfaces that a subclass doesn't, and every part adds a class, a name and a test. For one rule in one class that won't grow, a subclass is less code. I accept the extra pieces once a second independent rule appears or the base class belongs to someone else, because those are the cases where inheritance starts to copy code or to break without a compile error.",
      ],
    },
    {
      id: "where-inheritance-fits",
      title: "Where inheritance fits",
      variant: "inherit",
      focus: ["order"],
      body: [
        "The problems above come from inheriting implementation. Implementing an interface inherits no code and has none of them, and the Liskov substitution principle, that a subtype must keep every promise of its parent, applies to both. Inheriting code works when the base class is written for it: it is abstract, documents which of its own methods it calls, and leaves subclasses a few named steps to fill in, as the template method pattern does. Frameworks use this for UI controls and test fixtures, and their authors keep those calls stable between versions.",
        "Bloch's rule is to design and document a class for inheritance or else prohibit it. Kotlin makes classes final unless they are marked open, C# makes methods non-virtual unless they are marked virtual, Java lets every method be overridden unless it is marked final, and TypeScript has no keyword to prevent it. I seal classes that aren't written as base classes, and I reach for composition as soon as a class needs a second behaviour.",
      ],
    },
  ],
  compare: {
    title: "Side by side",
    rows: [
      { label: "The seat limit lives in", values: { inherit: "Online order, a subclass", wrap: "Seat limit, a wrapper", parts: "Seat limit, a seat rule" } },
      {
        label: "A member buying online",
        values: { inherit: "Online member order, discount copied", wrap: "Member price around Seat limit", parts: "Order with Seat limit and Member price" },
      },
      { label: "A batch over the limit", values: { inherit: "Refused after some are added", wrap: "Refused, nothing added", parts: "Refused, nothing added" } },
      { label: "Order adds a batch in one step", values: { inherit: "Limit skipped", wrap: "Limit holds", parts: "Limit holds" } },
      { label: "Signing in as a member", values: { inherit: "New order, seats added again", wrap: "Wrapped again, same order", parts: "Pricing replaced, same order" } },
      { label: "A third rule with two cases", values: { inherit: "Twice the classes", wrap: "One more wrapper", parts: "One more part" } },
      { label: "Extra code", values: { inherit: "None", wrap: "Forwarding methods", parts: "Two interfaces and the code that builds orders" } },
    ],
  },
  related: [
    { label: "Domain services, policies and specifications", href: "/blueprints/domain-services/" },
    { label: "Layered architecture", href: "/blueprints/layered-architecture/" },
  ],
};
