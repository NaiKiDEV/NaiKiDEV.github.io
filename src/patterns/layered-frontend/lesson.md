---
title: "Layers in a frontend"
summary: "How a frontend is split into presentation, business logic and services, and which way calls and imports point between them."
area: "frontend"
topics: [structure, state]
order: 1
intro: "A layered frontend groups code into three layers by responsibility: presentation (React components and hooks), business logic (rules and use cases in plain TypeScript) and services (the code that talks to the server). Each layer calls only the one below it, so the rules can be tested without React and the server's URLs and field names stay inside services. The example is a cart with three products, a stock limit and a server that has its own field names."
parts:
  - id: presentation
    label: "Presentation"
    role: "Components and hooks. Shows state and turns input into calls to business logic."
  - id: logic
    label: "Business logic"
    role: "Rules and use cases in plain TypeScript. Decides what is allowed and works out results."
  - id: services
    label: "Services"
    role: "The only code that talks to anything outside the page."
  - id: views
    label: "Components"
    sub: "AddButton"
    role: "Render what the hook gives them and call its add action. They know no URLs and no rules."
    terms: [AddButton, CartSummary]
    col: 0
    row: 0
  - id: hook
    label: "useCart"
    sub: "hook"
    role: "Reads the shared cart for a component and hands it the add action."
    terms: [useCart, add, useCartState, CartContext, useSyncExternalStore]
    col: 1
    row: 0
  - id: state
    label: "Cart state"
    sub: "shared"
    role: "The cart every component reads. Plain TypeScript with a subscribe method, so React can follow it without owning it."
    terms: [createCartState, CartState, CartView, refused]
    col: 2
    row: 0
  - id: rules
    label: "Cart rules"
    sub: "pure functions"
    role: "addProduct and total, pure functions that take a cart and return a result without changing it."
    terms: [addProduct, total, Added]
    col: 0
    row: 1
  - id: usecase
    label: "addToCart"
    sub: "use case"
    role: "Loads the cart, applies the rules and saves the result. The store it uses is passed in."
    terms: [addToCart]
    col: 1
    row: 1
    shape: core
  - id: port
    label: "CartStore"
    sub: "interface"
    role: "What the use case needs from storage: load and save. Declared by business logic, implemented by services."
    terms: [CartStore, memoryStore]
    col: 2
    row: 1
  - id: api
    label: "cartApi"
    sub: "CartStore over HTTP"
    role: "Implements CartStore with the server's cart endpoint and maps its JSON into the app's own types."
    terms: [cartApi]
    col: 1
    row: 2
  - id: http
    label: "http"
    sub: "fetch wrapper"
    role: "Sets headers, encodes the body and turns a failed response into an HttpError."
    terms: [http, HttpError]
    col: 2
    row: 2
  - id: server
    label: "Cart API"
    sub: "server"
    role: "Outside the frontend, with its own JSON and field names like unit_price_cents."
    terms: [unit_price_cents, qty]
    col: 2
    row: 3
    shape: external
edges:
  - { from: views, to: hook }
  - { from: hook, to: state }
  - { from: state, to: usecase }
  - { from: usecase, to: rules }
  - { from: usecase, to: port }
  - { from: api, to: port, kind: event }
  - { from: api, to: http }
  - { from: http, to: server }
files:
  - main.tsx
  - presentation/AddButton.tsx
  - presentation/CartSummary.tsx
  - presentation/use-cart.ts
  - presentation/cart-context.ts
  - logic/cart-state.ts
  - logic/cart.ts
  - logic/rules.ts
  - logic/add-to-cart.ts
  - logic/cart-store.ts
  - services/cart-api.ts
  - services/http.ts
zones:
  - { label: "Presentation", nodes: [views, hook] }
  - { label: "Business logic", nodes: [state, rules, usecase, port] }
  - { label: "Services", nodes: [api, http] }
steps:
  - title: "Three layers"
    body: |
      Presentation is React: components and the hooks they use. Business logic is plain TypeScript, with the rules and the steps of each action. Services are the only code that talks to anything outside the page.

      Presentation calls business logic, and business logic calls services. Because no layer calls the one above it, a rule runs in a test without React, and a change to how the page renders can't break a rule.
    detail: |
      I name the folders after the layers, `presentation/`, `logic/` and `services/`, so a wrong import stands out in review: a file in `logic/` that imports from `presentation/` is in the wrong layer.
    focus: [layers, preview]
    touches: [presentation, logic, services]
  - title: "Components"
    body: |
      `AddButton` renders a button and calls `add` when it's clicked. It doesn't know the cart's URL or how stock works. The only thing it reads back is whether its own product was `refused`, which switches its label to Sold out.
    detail: |
      I keep components this plain. When one starts deciding things, like whether a product can still be added, that decision moves into business logic, where a test can check it without rendering anything.
    focus: [editor, preview]
    file: "presentation/AddButton.tsx"
    lines: [[7, 8]]
    play: add
    touches: [presentation, views, hook]
  - title: "The useCart hook"
    body: |
      `useCart` connects React components to the cart state in business logic. It finds the cart state through `CartContext`, subscribes to it with `useSyncExternalStore`, and passes the state's `add` through without adding logic of its own.
    detail: |
      The hook doesn't keep its own copy of anything. If it held the cart in `useState`, every component calling it would get its own cart, and a button and a summary would disagree as soon as both were on screen.
    focus: [editor, calls]
    file: "presentation/use-cart.ts"
    lines: [[4, 8]]
    play: add
    touches: [presentation, hook, state]
  - title: "Cart state"
    body: |
      The cart the screen shows lives in `createCartState`, outside React. It holds the current `CartView`, lets anything subscribe, and runs the `addToCart` use case when asked to add. `AddButton` and `CartSummary` both read from it, so they always agree.
    detail: |
      Adds run one at a time, each queued behind the previous one. Without the queue, two quick clicks would both load the same cart, both save it with one more mug, and one add would be lost. A request that fails sets `failed` instead of throwing into a click handler, and `CartSummary` shows it.

      Because the cart state lives outside React, a test can drive it without rendering, and another framework could render the same state. React only follows it through `useSyncExternalStore`.
    focus: [editor, preview]
    file: "logic/cart-state.ts"
    lines: [[30, 44], [57, 60]]
    play: add
    touches: [logic, state, views, hook]
  - title: "Cart rules"
    body: |
      The cart rules are plain functions with no React and no `fetch`. `addProduct` takes a cart and a product and returns either a new cart or the reason it couldn't add the product, so a third mug comes back as `out-of-stock` because the mug's stock is 2.
    detail: |
      Because the problem comes back as a value, the caller has to check `ok` before TypeScript lets it touch `cart`. The function also never changes the cart it's given, which keeps React state updates simple and makes it easy to test.
    focus: [editor, preview]
    file: "logic/rules.ts"
    lines: [[11, 14]]
    play: add-until-empty
    touches: [logic, rules]
  - title: "A use case per action"
    body: |
      A use case is one user action written as a function. `addToCart` loads the cart, applies the rule, saves if it worked and returns the result, and it's the one place that knows the order of those steps.
    detail: |
      I write one of these for each thing a user can do. They stay short because the rules live in `rules.ts`, and loading and saving go through the `CartStore` passed in.
    focus: [editor, calls]
    file: "logic/add-to-cart.ts"
    lines: [[9, 12]]
    play: add
    touches: [logic, usecase, rules, port]
  - title: "Services"
    body: |
      `cartApi` is the only code that knows the cart's URL and the server's field names. It turns `unit_price_cents` and `qty` into the `price` and `quantity` the rest of the app uses, and back again when it saves.
    detail: |
      `http` holds what every endpoint shares: headers, encoding, and turning a failed response into an `HttpError`. A second endpoint would reuse it and only add its own mapping.
    focus: [editor, calls]
    file: "services/cart-api.ts"
    lines: [[17, 21]]
    play: add
    touches: [services, api, http, server]
  - title: "The store interface"
    body: |
      The use case has to load and save carts, but if it imported `cartApi`, business logic would depend on HTTP and couldn't run without a server. So business logic declares `CartStore`, the load and save it needs, and `cartApi` implements it.
    detail: |
      At runtime calls still go down, but the import points up: `services/` imports the interface from `logic/`, and `logic/` imports nothing from `services/`. In tests I pass `memoryStore` and run `addToCart` without a server or a mocked `fetch`.
    focus: [editor, layers]
    file: "logic/cart-store.ts"
    lines: [[3, 6]]
    touches: [port, usecase, api]
  - title: "The composition root"
    body: |
      The composition root is the one place that picks the real implementations. Here it's `main.tsx`: it creates the cart state with `cartApi`, starts loading the cart, and provides the state through `CartContext` at the root.
    detail: |
      `main.tsx` is the only file that imports from every layer. Everything else gets its dependencies handed in, so swapping the store for a test or a demo doesn't touch any other file.
    focus: [editor, layers]
    file: "main.tsx"
    lines: [[11, 12], [14, 18]]
    touches: [hook, state, port, api]
  - title: "The path of an add"
    body: |
      The button calls `add`, which runs `addToCart` through the cart state. The use case loads the cart through the store, checks the rules and saves. The cart state takes the answer, and every component reading it renders the new cart.
    detail: |
      Only the two requests, the load and the save, take real time. The rest are function calls in the same tab, so the layers add almost nothing at runtime. Their cost is more files and more indirection, which I think pays off once more than one screen uses the same rules.
    focus: [calls, layers]
    file: "logic/add-to-cart.ts"
    lines: [[9, 12]]
    play: add
    touches: [views, hook, state, usecase, rules, api, http, server]
  - title: "Where I'd stop"
    body: |
      A small app doesn't need all three layers. I start with components and services, and add business logic as its own layer the first time a rule needs its own tests or a second screen needs the same rule.
    detail: |
      When the app grows, I keep the same three folders but put them inside each feature, so `cart/` and `checkout/` each get their own `presentation/`, `logic/` and `services/`, with the same direction of calls inside each.
    focus: [layers, editor]
    touches: [presentation, logic, services]
---
