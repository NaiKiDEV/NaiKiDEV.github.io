import type { Blueprint } from "../kit/types";

const client = { x: 170, y: 10, w: 150, h: 36 };
const booking = { x: 150, y: 104, w: 190, h: 50 };
const pay = { x: 500, y: 92, w: 180, h: 42 };
const repos = { x: 500, y: 150, w: 180, h: 42 };
const order = { x: 30, y: 548, w: 140, h: 46 };
const show = { x: 200, y: 548, w: 140, h: 46 };
const customer = { x: 370, y: 548, w: 140, h: 46 };
const promo = { x: 540, y: 548, w: 140, h: 46 };
const pricing = { x: 225, y: 262, w: 130, h: 46 };
const elig = { x: 530, y: 256, w: 150, h: 44 };

const regions = {
  app: { x: 20, y: 62, w: 440, h: 148 },
  infra: { x: 480, y: 62, w: 220, h: 148 },
  domain: { x: 20, y: 224, w: 680, h: 386 },
};

const outer = { client, booking, pay, repos };

export const blueprint: Blueprint = {
  slug: "domain-services",
  title: "Domain services, policies and specifications",
  summary: "Where a business rule goes when no single entity owns it, and how domain services, policies and specifications hold it.",
  topics: ["domain", "structure"],
  order: 6,
  size: { w: 720, h: 620 },
  intro: [
    "Some business rules need facts from several [aggregates](/blueprints/aggregates/) (groups of objects loaded and saved as one unit) or from outside the model, so no single entity can own them. Domain-driven design has three patterns for such rules in the domain layer. A domain service is a stateless operation that holds the rule. A policy is one version of a rule that varies, held in an object and chosen per case, and a specification is a condition written as an object that combines with others through and, or and not. The variants differ in where the rule lives: in the application service that runs the use case, in one entity, or in a domain service, alone or with policies and specifications.",
    "The examples come from a ticketing service where a seat's price depends on its zone, members get 10% off, a promo code adds its own percentage, the total discount is capped at 20%, and a customer may hold at most eight tickets for one performance.",
  ],
  pieces: [
    { id: "client", label: "Box office app", sub: "browser", shape: "actor" },
    { id: "booking", label: "Booking service", sub: "application service" },
    { id: "pay", label: "Payment client", sub: "infrastructure service" },
    { id: "repos", label: "Repositories", sub: "SQL" },
    { id: "order", label: "Order", sub: "aggregate root", shape: "core" },
    { id: "show", label: "Performance", sub: "zones, sale stage", shape: "core" },
    { id: "customer", label: "Customer", sub: "membership", shape: "core" },
    { id: "promo", label: "Promo code", sub: "percent off", shape: "core" },
    { id: "pricing", label: "Pricing", sub: "domain service" },
    { id: "elig", label: "Eligibility", sub: "domain service" },
    { id: "policy", label: "Discount policy", sub: "per performance", shape: "port" },
    { id: "std", label: "Standard discounts", sub: "member, code, cap 20%" },
    { id: "prem", label: "Premiere discounts", sub: "members only, cap 10%" },
    { id: "within", label: "Within limit", sub: "at most 8" },
    { id: "sale", label: "Sale open" },
    { id: "general", label: "General sale" },
    { id: "presale", label: "Member presale" },
  ],
  regions: [
    { id: "app", label: "Application" },
    { id: "infra", label: "Infrastructure" },
    { id: "domain", label: "Domain" },
  ],
  arrows: [
    { id: "c-client-booking", from: "client", to: "booking", kind: "call" },
    { id: "c-booking-repos", from: "booking", to: "repos", kind: "call" },
    { id: "c-booking-pay", from: "booking", to: "pay", kind: "call" },
    { id: "c-booking-order", from: "booking", to: "order", kind: "call" },

    { id: "c-booking-show", from: "booking", to: "show", kind: "call" },
    { id: "c-booking-customer", from: "booking", to: "customer", kind: "call" },
    { id: "c-booking-promo", from: "booking", to: "promo", kind: "call" },

    { id: "c-order-show", from: "order", to: "show", kind: "call" },
    { id: "c-order-customer", from: "order", to: "customer", kind: "call" },
    { id: "c-order-promo", from: "order", to: "promo", kind: "call" },
    { id: "c-order-repos", from: "order", to: "repos", kind: "call" },

    { id: "c-booking-pricing", from: "booking", to: "pricing", kind: "call" },
    { id: "c-booking-elig", from: "booking", to: "elig", kind: "call", bend: 30 },
    { id: "c-pricing-show", from: "pricing", to: "show", kind: "call" },
    { id: "c-pricing-customer", from: "pricing", to: "customer", kind: "call" },
    { id: "c-pricing-promo", from: "pricing", to: "promo", kind: "call", bend: 70 },

    { id: "c-pricing-policy", from: "pricing", to: "policy", kind: "call" },
    { id: "c-policy-std", from: "policy", to: "std", kind: "call" },
    { id: "c-policy-prem", from: "policy", to: "prem", kind: "call" },
    { id: "c-std-customer", from: "std", to: "customer", kind: "call" },
    { id: "c-std-promo", from: "std", to: "promo", kind: "call" },
    { id: "c-prem-customer", from: "prem", to: "customer", kind: "call" },

    { id: "c-elig-within", from: "elig", to: "within", kind: "call", label: "and" },
    { id: "c-elig-sale", from: "elig", to: "sale", kind: "call", label: "and" },
    { id: "c-sale-general", from: "sale", to: "general", kind: "call", label: "or" },
    { id: "c-sale-presale", from: "sale", to: "presale", kind: "call", label: "or" },
    { id: "c-repos-elig", from: "repos", to: "elig", kind: "call" },
  ],
  variants: [
    {
      id: "use-case",
      label: "In the use case",
      pieces: { ...outer, order, show, customer, promo },
      regions,
      arrows: ["c-client-booking", "c-booking-repos", "c-booking-pay", "c-booking-order", "c-booking-show", "c-booking-customer", "c-booking-promo"],
    },
    {
      id: "entity",
      label: "In Order",
      pieces: { ...outer, order: { x: 300, y: 330, w: 140, h: 46 }, show, customer, promo },
      regions,
      arrows: ["c-client-booking", "c-booking-repos", "c-booking-pay", "c-booking-order", "c-order-show", "c-order-customer", "c-order-promo", "c-order-repos"],
    },
    {
      id: "service",
      label: "Domain service",
      pieces: { ...outer, order, show, customer, promo, pricing, elig },
      regions,
      arrows: [
        "c-client-booking",
        "c-booking-repos",
        "c-booking-pay",
        "c-booking-order",
        "c-booking-pricing",
        "c-booking-elig",
        "c-pricing-show",
        "c-pricing-customer",
        "c-pricing-promo",
      ],
    },
    {
      id: "policy",
      label: "Policies",
      pieces: {
        ...outer,
        order,
        show,
        customer,
        promo,
        pricing,
        elig,
        policy: { x: 330, y: 370, w: 170, h: 40 },
        prem: { x: 300, y: 462, w: 150, h: 40 },
        std: { x: 480, y: 462, w: 150, h: 40 },
      },
      regions,
      subs: { show: "zones, policy" },
      arrows: [
        "c-client-booking",
        "c-booking-repos",
        "c-booking-pay",
        "c-booking-order",
        "c-booking-pricing",
        "c-booking-elig",
        "c-pricing-show",
        "c-pricing-policy",
        "c-policy-std",
        "c-policy-prem",
        "c-std-customer",
        "c-std-promo",
        "c-prem-customer",
      ],
    },
    {
      id: "spec",
      label: "Specification",
      pieces: {
        ...outer,
        order,
        show,
        customer,
        promo,
        pricing,
        elig,
        within: { x: 390, y: 330, w: 115, h: 40 },
        sale: { x: 560, y: 330, w: 110, h: 40 },
        general: { x: 440, y: 400, w: 115, h: 38 },
        presale: { x: 565, y: 400, w: 125, h: 38 },
      },
      regions,
      labels: { elig: "Eligible" },
      subs: { elig: "specification" },
      arrows: [
        "c-client-booking",
        "c-booking-repos",
        "c-booking-pay",
        "c-booking-order",
        "c-booking-pricing",
        "c-booking-elig",
        "c-pricing-show",
        "c-pricing-customer",
        "c-pricing-promo",
        "c-elig-within",
        "c-elig-sale",
        "c-sale-general",
        "c-sale-presale",
        "c-repos-elig",
      ],
    },
  ],
  scenarios: [
    { id: "price", label: "Member with a code", tone: "write" },
    { id: "premiere", label: "Premiere", tone: "write" },
    { id: "limit", label: "Three more tickets", tone: "write" },
    { id: "presale", label: "Presale list", tone: "read" },
  ],
  sections: [
    {
      id: "in-the-use-case",
      title: "Rules in the application service",
      variant: "use-case",
      focus: ["show", "customer", "promo"],
      play: "price",
      body: [
        "An application service runs one use case: it loads what the use case needs, calls the domain, saves the result and talks to outside systems. When the price is computed there, [[booking|Booking service]] reads the zone price from [[show|Performance]], the membership from [[customer|Customer]] and the percentage from [[promo|Promo code]], then adds the discounts and applies the cap itself.",
        "The rule then lives outside the [domain layer](/blueprints/layered-architecture/), and the domain objects become records that the service reads. Another use case that needs a price, such as exchanging a ticket or showing prices on the seat map, has to call into this one or copy the arithmetic, and a test of the rule has to set up repositories and a payment fake to reach it.",
      ],
    },
    {
      id: "in-one-entity",
      title: "Rules in one entity",
      variant: "entity",
      focus: ["order", "c-order-show", "c-order-customer", "c-order-promo", "c-order-repos"],
      play: "limit",
      body: [
        "Giving the rule to [[order|Order]] keeps it in the domain, but Order then needs the performance's zone prices, the customer's membership and the promo code, either as object references to three other aggregates or through lookups. The ticket limit counts tickets in the customer's other orders, so Order also needs [[c-order-repos|a repository]] and reads that count from the database before it accepts or refuses.",
        "An entity that reads from a repository can't be created in a test without one, and code that loads an order can't tell what the order will read. References to Performance and Customer make it easy to change them in the same transaction as the order, although each transaction should save one aggregate. The choice of Order is also arbitrary, because the price depends on the performance and the customer as much as on the order.",
      ],
    },
    {
      id: "domain-service",
      title: "A domain service",
      variant: "service",
      focus: ["pricing", "elig"],
      play: "price",
      body: [
        "Eric Evans describes a domain service as an operation that matters to the domain but is not a natural responsibility of any entity or value object. It keeps no state between calls, its inputs and outputs are domain objects, and its name comes from the ubiquitous language, the vocabulary that developers and the business share. [[pricing|Pricing]] takes a seat, a performance, a customer and an optional code and returns an amount. [[elig|Eligibility]] takes a performance, a customer, the tickets already held and the number wanted, and answers yes or no.",
        "Each aggregate still answers for its own facts. [[show|Performance]] knows which zone a seat is in and what that zone costs, and [[promo|Promo code]] knows its percentage and whether it is valid on the performance's date. Pricing combines those answers under the cap, so the rule has one home in the domain layer, and every use case that needs a price calls the same operation.",
      ],
    },
    {
      id: "three-services",
      title: "Application, domain and infrastructure services",
      variant: "service",
      focus: ["booking", "pricing", "pay"],
      body: [
        "Evans separates three kinds of service, and the shared word makes them easy to confuse. [[booking|Booking service]] is an application service: it owns the use case and its transaction, loads aggregates through repositories, calls Eligibility and Pricing, places the order, saves it and asks for the payment, and it makes no business decision of its own. [[pricing|Pricing]] is a domain service: it makes a decision and touches no database, network or clock. [[pay|Payment client]] is an infrastructure service, a technical capability with no business meaning, implemented outside the domain.",
        "I decide where a line belongs by asking whether the people who run the box office would recognise it as a rule, such as the cap on discounts. If they would, it goes in the domain. Loading, saving, transactions and calls to other systems go in the application or infrastructure layer, and an if statement about members in an application service is a rule that has left the domain.",
      ],
      snippet: {
        lang: "ts",
        code: `class BookingService {
  async buy(cmd: BuySeat): Promise<OrderId> {
    const performance = await this.performances.get(cmd.performance);
    const customer = await this.customers.get(cmd.customer);
    const code = cmd.code ? await this.codes.get(cmd.code) : null;
    const held = await this.orders.ticketsHeld(customer.id, performance.id);

    this.eligibility.check(performance, customer, held, 1);
    const price = this.pricing.price(cmd.seat, performance, customer, code);

    const order = Order.place(await this.orders.nextId(), customer.id, cmd.seat, price);
    await this.orders.save(order);
    await this.payments.charge(order.id, price);
    return order.id;
  }
}`,
      },
    },
    {
      id: "inputs",
      title: "Data from other aggregates",
      variant: "service",
      focus: ["booking", "repos", "elig"],
      play: "limit",
      body: [
        "Eligibility needs the number of tickets the customer already holds for the performance, which lives in other orders. [[booking|Booking service]] reads that count through [[repos|the repositories]] and passes it in, so [[elig|Eligibility]] stays a calculation over its arguments and refuses a purchase that would take the customer over the limit.",
        "The other option is to give Eligibility a repository interface declared in the domain layer (a [port](/blueprints/layered-architecture/)) and let it count. Its tests then need a fake, and the application service no longer shows every read in the use case, so I pass values in and give the service a repository only when what it must read depends on an answer it computes first. Either way the count comes from other aggregates, so two purchases at the same moment can both read the same count and both pass. A domain service gives the rule one place in the code, and keeping the limit exact under concurrent purchases needs something that serialises them, such as a lock per customer and performance.",
      ],
    },
    {
      id: "policies",
      title: "Policies",
      variant: "policy",
      focus: ["policy", "std", "prem"],
      play: "premiere",
      body: [
        "Some rules exist in several versions at once. Most performances use the standard discounts, while a premiere refuses promo codes and caps the total discount at 10%, which leaves members their own discount and nothing more. A policy is an object that holds one version of such a rule behind a shared interface. Evans takes it from the Strategy design pattern, which the Gang of Four book also calls Policy.",
        "[[show|Performance]] names its [[policy|discount policy]], and [[pricing|Pricing]] asks that policy for the discount instead of branching on the kind of performance, so [[std|Standard discounts]] and [[prem|Premiere discounts]] each hold one version. A new kind of performance adds a class and leaves Pricing unchanged, and a policy can be chosen per performance, per venue or per tenant in the same way, for refunds as well as discounts.",
      ],
    },
    {
      id: "policy-cost",
      title: "Policy or settings",
      variant: "policy",
      focus: ["policy", "show"],
      body: [
        "A policy costs an interface, a class per version and a mapping from the name stored with each performance to the object, which fails at runtime when a stored name has no class. Which policy a performance uses is data, so moving a performance from standard to premiere discounts is a change to its record and needs the same care as changing a price.",
        "When the versions differ only in numbers, such as a cap of 20% against 10%, settings stored on the performance are enough and need no class. I add a policy when the logic differs, as when a premiere refuses codes altogether, or when the business already talks about the rule as a named thing it picks per performance.",
      ],
    },
    {
      id: "specification",
      title: "Specifications",
      variant: "spec",
      focus: ["elig", "within", "sale", "general", "presale"],
      play: "limit",
      body: [
        "A specification is a predicate written as an object: it takes a candidate and answers whether the candidate satisfies it. In the pattern as Evans and Martin Fowler describe it, small specifications combine with and, or and not into larger ones. [[elig|Eligible]] is [[within|Within limit]] and [[sale|Sale open]], where Sale open is [[general|General sale]] or [[presale|Member presale]]. The candidate is a customer and a performance with the tickets held and the tickets wanted.",
        "Each part has a name the business uses and can be tested alone, and the combination reads like the rule. Evaluation stops early, as an ordinary and does: when a purchase would take the customer over the limit, Within limit fails and Sale open is never checked.",
      ],
      snippet: {
        lang: "ts",
        code: `const eligible = withinLimit.and(generalSale.or(memberPresale));

eligible.isSatisfiedBy({ customer, performance, held: 6, wanted: 3 });
customers.matching(eligible, performance);`,
      },
    },
    {
      id: "selection",
      title: "Validation, selection and building",
      variant: "spec",
      focus: ["repos", "elig", "c-repos-elig"],
      play: "presale",
      body: [
        "Evans and Fowler name three uses for one specification. Validation checks a single candidate, as a purchase does. Selection finds every candidate that satisfies it: before a premiere's presale, the box office lists the customers who may still buy, and [[repos|the customer repository]] leaves out everyone who is not a member or already holds eight tickets.",
        "Building creates something that satisfies the specification, such as a seat finder that proposes seats meeting the zone and the number of adjacent seats the buyer asked for. All three use the same definition, so a change to the presale rule changes what a purchase accepts and what the list contains together.",
      ],
    },
    {
      id: "spec-queries",
      title: "Specifications as queries",
      variant: "spec",
      focus: ["repos", "c-repos-elig", "within", "presale"],
      body: [
        "To select in the database, [[repos|the repository]] translates the specification into SQL, each part into its own condition. [[within|Within limit]] becomes a comparison of the customer's ticket count with the limit, and [[presale|Member presale]] becomes a test on the performance's sale stage and the customer's membership. Every part then exists twice, once as code that checks objects and once as SQL. If cancelled orders stop counting toward the limit in code but still count in the query, a purchase and the presale list disagree about the same customer.",
        "Catching that needs tests that run both forms against the same cases. The alternatives are to load the candidates and check them in memory, which is fine for a few hundred customers, or to write the specification in a form both sides understand, such as a .NET expression tree that an ORM can translate. I translate only the specifications used to select from large tables.",
      ],
    },
    {
      id: "too-many-services",
      title: "Too many services",
      variant: "service",
      focus: ["order", "show", "customer", "promo"],
      body: [
        "A domain service is for a rule that no single object can answer. When every rule becomes one, the entities turn into data with getters and the services into [transaction scripts](/blueprints/aggregates/) with domain names, which Fowler calls an anemic domain model. A limit on the seats in one order reads only the order, so it belongs on [[order|Order]], and whether a promo code is valid on a date reads only the code, so it belongs on [[promo|Promo code]].",
        "When a method of a domain service reads only one aggregate, I move it onto that aggregate. What remains in the service then combines answers the objects give, and each object keeps the rules about itself.",
      ],
    },
    {
      id: "not-worth-it",
      title: "When I wouldn't bother",
      variant: "service",
      focus: ["pricing", "elig"],
      body: [
        "In a language with plain functions, a domain service with one stateless method is a function. A pricing function in a module of the domain layer gives the same separation without a class, an interface or a registration in the dependency container. I make it a class when it needs collaborators handed to it, such as the policy lookup.",
        "A policy needs at least two versions in use at the same time; with one version, the interface only predicts a second. A specification earns its classes when the same rule is used both to check and to select, or is combined differently in several places. A condition used once stays a method on the aggregate or a line in the domain service.",
      ],
    },
  ],
  compare: {
    title: "Side by side",
    rows: [
      {
        label: "Pricing lives in",
        values: { "use-case": "Booking service", entity: "Order", service: "Pricing", policy: "Pricing and one policy per performance", spec: "Pricing" },
      },
      {
        label: "Eligibility lives in",
        values: { "use-case": "Booking service", entity: "Order, with a repository", service: "Eligibility", policy: "Eligibility", spec: "Eligible, built from three specifications" },
      },
      {
        label: "Order depends on",
        values: { "use-case": "Ids of other aggregates", entity: "Performance, Customer, Promo code and a repository", service: "Ids of other aggregates", policy: "Ids of other aggregates", spec: "Ids of other aggregates" },
      },
      {
        label: "Premiere discounts",
        values: { "use-case": "A branch in Booking service", entity: "A branch in Order", service: "A branch in Pricing", policy: "A class of their own", spec: "A branch in Pricing" },
      },
      {
        label: "Listing who may buy",
        values: { "use-case": "A query with the rules copied", entity: "A query with the rules copied", service: "Load all, check each", policy: "Load all, check each", spec: "The same specification as SQL" },
      },
      {
        label: "Testing the rules needs",
        values: { "use-case": "Fake repositories and payments", entity: "A fake repository", service: "Domain objects", policy: "Domain objects", spec: "Domain objects, and a database for the SQL" },
      },
    ],
  },
  related: [
    { label: "Aggregates", href: "/blueprints/aggregates/" },
    { label: "Layered architecture", href: "/blueprints/layered-architecture/" },
  ],
};
