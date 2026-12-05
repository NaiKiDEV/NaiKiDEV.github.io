---
title: "Commands and events"
summary: "Changing state only through queued commands, and letting stores react to each other's events."
area: "frontend"
topics: [state, structure, async]
order: 3
intro: "This is the setup I use once several pieces of state have to react to the same change. State only changes through commands, and stores tell each other what happened through events. The example is the same small shop, split into three stores: the cart, stock that lives on a server, and notices for the messages that pop up. The Timeline window records everything they do."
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
      In the layers lesson the button called `add` and the cart changed. Here the button queues a command instead: `addItem`, with the product's id as the payload. The cart's handler for `addItem` is the only code that changes its items.
    detail: |
      Every change now has a name and a payload. I can log it, replay it in a test, or find it in the Timeline window. That's most of what I get back for the extra ceremony.
    focus: [preview, editor]
    file: "shop/cart.ts"
    lines: [[7, 11], [15, 20]]
    play: add
  - title: "A queue per store"
    body: |
      `queue` doesn't run the handler straight away. It puts the command at the end of the store's queue, and `drain` runs the handlers one at a time, in order. When a handler is async, the next command waits until it has finished.
    detail: |
      `queue` also returns a promise of the final status: `handled`, `failed`, or `invalid` when nothing handles that command. I rarely await it in components. `loadShop` does, because the shop has nothing to show until stock has loaded.
    focus: [editor, panel]
    file: "kernel/store.ts"
    lines: [[56, 67], [111, 124]]
    play: add
  - title: "Handlers and event handlers"
    body: |
      A command handler gets the store's `state`, `setState` and `emit`. An event handler gets `state` and `queue`, and no `setState`. When stock emits `soldOut`, its event handler can't correct the numbers itself, so it queues `loadStock` like any other caller would.
    detail: |
      That keeps the flow going one way. A command changes state and emits events, and an event can lead to more commands. Every state change sits under a command in the timeline, so I never have to wonder which code made it.
    focus: [editor, panel]
    file: "shop/stock.ts"
    lines: [[22, 29], [35, 37]]
    play: sold-out
  - title: "Stores that don't know each other"
    body: |
      The cart never imports stock. When an item is added it emits `itemAdded`, and `wire` is the one place that says stock should reserve one when that happens.
    detail: |
      Each store can be read and tested on its own. If another store wants to hear about added items, it gets a line in `wire` and the cart stays as it is. In the timeline, `reserve` sits under `itemAdded` even though it ran in a different store.
    focus: [editor, panel]
    file: "shop/wiring.ts"
    lines: [[8, 11]]
    play: add
  - title: "Sealing"
    body: |
      `createShop` builds each store with its handlers and then seals it. A sealed store only has `state`, `queue` and `subscribe`. Everything outside the store files gets the sealed version.
    detail: |
      Without sealing, any file could register another handler or set state from outside a command, and the rules above would only hold as long as everyone remembered them. `Products` reads stock and queues `addItem`, which is all it needs.
    focus: [editor, preview]
    file: "shop/shop.ts"
    lines: [[15, 24]]
  - title: "Async handlers wait their turn"
    body: |
      `reserve` calls the server and waits for the answer. Click Add three times quickly and the cart handles all three at once, while stock takes them one by one. The count under `stock` at the top of the Timeline is the reservations still waiting.
    detail: |
      The handler calls `setState` twice, once to mark the product as being held and once with the server's answer, and each call shows up as its own state row. Because the next `reserve` only starts once the previous one is done, it always works from the last level the server gave back.
    focus: [panel, calls]
    file: "shop/stock.ts"
    lines: [[22, 29]]
    play: add-three
  - title: "A refusal across stores"
    body: |
      There are two mugs in stock. Click Add three times before the first reservation is back and the server turns the third one down. Stock emits `soldOut`, and through `wire` the cart takes the mug back out while notices shows a message.
    detail: |
      The cart showed the third mug before stock had answered. I'm fine with that in a cart. Most adds go through, and when one doesn't, the correction arrives as its own command with a reason attached.
    focus: [preview, panel]
    file: "shop/wiring.ts"
    lines: [[12, 15]]
    play: sold-out
  - title: "Reading the timeline"
    body: |
      The timeline subscribes to every store and records each event along with the state of all the stores at that moment. Clicking a row in the Timeline window shows the state as it was right then, and lights up what caused the row and what it went on to cause.
    detail: |
      Ids are shared across stores and every command and event carries the id of whatever caused it, so I can follow a click all the way to a message in another store. `createShop` connects the timeline before calling `wire`, so it records each event before any other store reacts to it.

      It's the thing I miss most when I go back to plain shared state.
    focus: [panel, editor]
    file: "kernel/timeline.ts"
    lines: [[38, 51]]
    play: sold-out
  - title: "Where I'd stop"
    body: |
      For a cart with a button and a summary, the shared state from the layers lesson is enough. I reach for commands and events when a second piece of state has to react to the first, or when async work has to happen in a fixed order.
    detail: |
      The cost is indirection. A click no longer leads straight to the code it runs, and I have to read `wire` to see what happens next. The timeline pays most of that back, and I wouldn't use this setup without one.
    focus: [editor, panel]
---
