---
title: "Layers in a frontend"
summary: "Splitting a frontend into presentation, business logic and services, and how a click travels through them."
area: "frontend"
topics: [structure, state]
order: 1
intro: "This is how I split a frontend once it grows past a few screens. Components show things, plain TypeScript decides things, and a thin layer talks to the server. Calls only go one way, down. The example is a small cart with three products, a stock limit and a server that has its own field names."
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
    role: "Render what they're given and call the hook. No URLs, no rules."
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
    role: "addProduct and total. They take values and return values."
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

      A component can call business logic, and business logic can call a service. Nothing calls upward.
    detail: |
      I name the folders after the layers, so a wrong import stands out in review. If a file in `logic/` imports from `presentation/`, something is in the wrong place.
    focus: [layers, preview]
    touches: [presentation, logic, services]
  - title: "Presentation"
    body: |
      `AddButton` renders a button and calls `add` when it's clicked. It doesn't know the cart's URL or how stock works. The only thing it reads back is whether its own product was `refused`, to pick its label.
    detail: |
      I try to keep components this plain. When a component starts deciding things, like whether a product can still be added, I move that decision into business logic and pass the result down.
    focus: [editor, preview]
    file: "presentation/AddButton.tsx"
    lines: [[7, 8]]
    play: add
    touches: [presentation, views, hook]
  - title: "The hook in between"
    body: |
      `useCart` is where React meets the rest of the code, and it's short on purpose. It finds the cart state from `CartContext`, subscribes to it with `useSyncExternalStore`, and passes the state's `add` through.
    detail: |
      The hook doesn't keep its own copy of anything. If it held the cart in `useState`, every component calling it would get its own cart, and a button and a summary would disagree as soon as both were on screen.
    focus: [editor, calls]
    file: "presentation/use-cart.ts"
    lines: [[4, 8]]
    play: add
    touches: [presentation, hook, state]
  - title: "Where the cart lives"
    body: |
      The cart the screen shows lives in `createCartState`, outside React. It holds the current `CartView`, lets anything subscribe, and runs the `addToCart` use case when asked to add. `AddButton` and `CartSummary` both read from it, so they always agree.
    detail: |
      It also runs adds one at a time. Without the queue, two quick clicks would both load the same cart and the second save would overwrite the first. A request that fails sets `failed` instead of throwing into a click handler, and `CartSummary` shows it.

      Keeping all this outside React means it's plain TypeScript: easy to test, and it doesn't care which framework renders the page. React only follows it through `useSyncExternalStore`.
    focus: [editor, preview]
    file: "logic/cart-state.ts"
    lines: [[30, 44], [57, 60]]
    play: add
    touches: [logic, state, views, hook]
  - title: "Business logic"
    body: |
      The rules are plain functions. `addProduct` takes a cart and a product and returns either a new cart or the reason it couldn't add the product. There's no React and no `fetch` in here.
    detail: |
      Because the problem comes back as a value, the caller has to check `ok` before TypeScript lets it touch `cart`. The function also never changes the cart it's given, which keeps React state updates simple and makes it easy to test.
    focus: [editor, preview]
    file: "logic/rules.ts"
    lines: [[11, 14]]
    play: add-until-empty
    touches: [logic, rules]
  - title: "A use case per action"
    body: |
      `addToCart` is the whole action in four lines: load the cart, apply the rule, save if it worked, return the result. It's the one place that knows the order of those steps.
    detail: |
      I write one of these for each thing a user can do. They stay short because the rules live in `rules.ts` and the I/O sits behind the store.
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
  - title: "The store is an interface"
    body: |
      The use case has to load and save carts, but if it imported `cartApi` the business layer would depend on HTTP. So the business layer declares `CartStore`, and `cartApi` implements it.
    detail: |
      Calls still go down, but the type dependency points up: `services/` imports from `logic/`, never the other way. In tests I pass `memoryStore` and run `addToCart` without a server or a mocked `fetch`.
    focus: [editor, layers]
    file: "logic/cart-store.ts"
    lines: [[3, 6]]
    touches: [port, usecase, api]
  - title: "Picking the real store"
    body: |
      Something has to decide that the app talks to `cartApi`. I do that once, in `main.tsx`: create the cart state with `cartApi`, load it, and put it into `CartContext` at the root.
    detail: |
      `main.tsx` is the only file that imports from every layer. Everything else gets its dependencies handed in, so swapping the store for a test or a demo doesn't touch any other file.
    focus: [editor, layers]
    file: "main.tsx"
    lines: [[11, 12], [14, 18]]
    touches: [hook, state, port, api]
  - title: "One click, top to bottom"
    body: |
      The button calls `add`, which runs `addToCart` through the cart state. The use case loads the cart through the store, checks the rules and saves. The cart state takes the answer, and every component reading it renders the new cart.
    detail: |
      Only the two requests take real time. The rest are function calls in the same tab, so the layers cost very little when the app runs. What they cost is files, and I think that's worth it once more than one screen uses the same rules.
    focus: [calls, layers]
    file: "logic/add-to-cart.ts"
    lines: [[9, 12]]
    play: add
    touches: [views, hook, state, usecase, rules, api, http, server]
  - title: "Where I'd stop"
    body: |
      Not every app needs all of this. In a small app I start with components and services, and add a business layer the first time a rule needs its own tests, or a second screen needs the same rule.
    detail: |
      When the app grows, I keep the same three folders but put them inside each feature, so `cart/` and `checkout/` each get their own `presentation/`, `logic/` and `services/`. Calls still only go down inside each one.
    focus: [layers, editor]
    touches: [presentation, logic, services]
---
