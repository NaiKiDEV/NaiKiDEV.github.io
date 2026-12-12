---
title: "Commands and events"
summary: "How stores change state only through queued commands, and react to each other through events."
area: "frontend"
topics: [state, structure, async]
order: 3
intro: "In this architecture a store's state changes only through commands: named requests with a payload, which the store queues and handles one at a time. After a change the store emits an event that says what happened, and other stores react by queueing commands of their own, so several pieces of state can follow the same change without importing each other. The example is a small shop with three stores: the cart, stock that lives on a server, and notices for messages to the user."
windows: [preview, editor, panel, calls]
panel:
  title: "Timeline"
introFocus: [preview, panel]
columns: ["UI", "Stores", "Service", "Server"]
parts: []
files:
  - shop/cart.ts
  - shop/stock.ts
  - shop/notices.ts
  - shop/wiring.ts
  - shop/shop.ts
  - shop/catalog.ts
  - kernel/store.ts
  - kernel/types.ts
  - kernel/timeline.ts
  - services/stock-api.ts
  - presentation/Products.tsx
  - presentation/Cart.tsx
  - presentation/Notices.tsx
  - presentation/use-store.ts
  - presentation/shop-context.ts
steps:
  - title: "Changes go through commands"
    body: |
      A product's Add button doesn't change the cart. It queues the command `addItem` with the product's id as the payload, and the cart's handler for `addItem` is the only code that changes its items.
    detail: |
      Because every change has a name and a payload, it can be logged, replayed in a test, or recorded together with the state it produced. That's what I get in exchange for the extra step between a button and the state it changes.
    focus: [preview, editor]
    file: "shop/cart.ts"
    lines: [[7, 11], [15, 20]]
    play: add
  - title: "A queue per store"
    body: |
      `queue` doesn't run the handler straight away. It puts the command at the end of the store's queue, and `drain` runs the handlers one at a time, in order. When a handler is async, the next command waits until it has finished, so two handlers in one store never overlap.
    detail: |
      `queue` also returns a promise of the final status: `handled`, `failed`, or `invalid` when nothing handles that command. I rarely await it in components. `loadShop` does, because the shop has nothing to show until stock has loaded.
    focus: [editor, panel]
    file: "kernel/store.ts"
    lines: [[56, 67], [111, 124]]
    play: add
  - title: "Command handlers and event handlers"
    body: |
      A command handler gets the store's `state`, `setState` and `emit`. An event handler gets `state` and `queue`, and no `setState`. When stock emits `soldOut`, its event handler can't correct the numbers itself, so it queues `loadStock` like any other caller would.
    detail: |
      The flow goes one way. A command changes state and emits events, and an event can only lead to more commands, so every state change belongs to a command and can be traced to the code that made it.
    focus: [editor, panel]
    file: "shop/stock.ts"
    lines: [[22, 29], [35, 37]]
    play: sold-out
  - title: "Stores that don't know each other"
    body: |
      The cart never imports stock. When an item is added it emits `itemAdded`, and `wire` is the one place that says stock should reserve the product when that happens.
    detail: |
      Each store can be read and tested on its own. If another store needs to know about added items, it gets a line in `wire` and the cart stays as it is. The `reserve` command still records `itemAdded` as its cause, even though it runs in a different store.
    focus: [editor, panel]
    file: "shop/wiring.ts"
    lines: [[8, 11]]
    play: add
  - title: "Sealing"
    body: |
      `createShop` builds each store with its handlers and then seals it. A sealed store only has `state`, `queue` and `subscribe`. Everything outside the store files gets the sealed version.
    detail: |
      Without sealing, any file could register a handler of its own or replace an existing one, and the rules above would only hold as long as everyone remembered them. `Products` reads stock and queues `addItem`, which is all it needs.
    focus: [editor, preview]
    file: "shop/shop.ts"
    lines: [[15, 24]]
  - title: "Async handlers in the queue"
    body: |
      `reserve` calls the server and waits for the answer. When three notebooks are added in quick succession, the cart handles its three `addItem` commands straight away because they're synchronous, while the three `reserve` commands wait in the stock queue and run one after another.
    detail: |
      The handler calls `setState` twice, once to mark the product as being held and once with the server's answer. Because the next `reserve` only starts once the previous one is done, it always works from the last level the server gave back. The cost is time: three reservations take three round trips in a row instead of overlapping.
    focus: [panel, calls]
    file: "shop/stock.ts"
    lines: [[22, 29]]
    play: add-three
  - title: "A refusal across stores"
    body: |
      There are two mugs in stock. When three are added before the first reservation comes back, the server turns the third reservation down. Stock emits `soldOut`, and `wire` answers it by queueing `removeItem` for the mug on the cart and a `show` with a message on notices.
    detail: |
      The cart shows the third mug before stock has answered. I accept that in a cart because most adds go through, and when one doesn't, the correction arrives as its own command with the refusal recorded as its cause.
    focus: [preview, panel]
    file: "shop/wiring.ts"
    lines: [[12, 15]]
    play: sold-out
  - title: "A timeline of every store"
    body: |
      The timeline is a recorder that subscribes to every store and keeps each event together with the state of all the stores at that moment. Because every entry holds a full snapshot, the state at any recorded point can be read back without replaying anything.
    detail: |
      Ids come from one counter shared by all stores, and every command and event carries the id of whatever caused it, so the chain from an `addItem` to a message in notices can be followed link by link. `createShop` connects the timeline before calling `wire`, so it records each event before any other store reacts to it.
    focus: [panel, editor]
    file: "kernel/timeline.ts"
    lines: [[38, 51]]
    play: sold-out
  - title: "Where I'd stop"
    body: |
      For a cart with a button and a summary, one shared store that components read and update directly is enough. I reach for commands and events when a second piece of state has to react to the first, or when async work has to happen in a fixed order.
    detail: |
      The cost is indirection. A button no longer leads straight to the code it runs, and to see what follows an event in another store I have to read `wire`. A timeline recovers most of that, and I wouldn't use this setup without one.
    focus: [editor, panel]
---
