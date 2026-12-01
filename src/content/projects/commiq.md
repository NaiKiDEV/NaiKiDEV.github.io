---
title: "commiq"
summary: "A frontend state library where every change starts as a command and ends as an event."
kind: "Library"
order: 2
stack: ["TypeScript", "React", "OpenTelemetry", "Next.js docs"]
links:
  source: https://github.com/NaiKiDEV/commiq
  docs: https://naikidev.github.io/commiq/docs
shots:
  - src: /shots/commiq-1.webp
    width: 1920
    height: 1200
    alt: "The commiq example app's order pipeline, with the devtools timeline linking commands to events across four stores."
  - src: /shots/commiq-2.webp
    width: 1280
    height: 661
    alt: "commiq devtools causality graph of an order flowing through payment and fulfilment."
  - src: /shots/commiq-3.webp
    width: 1280
    height: 1012
    alt: "An order store written with commiq, in the example app's code explorer."
intro: "When any code can change state, it's hard to say why something changed. commiq borrows from event-driven backends. Commands wait in a queue and run one at a time, every change goes out as an event, and each one remembers what caused it, so the devtools can trace an update back to where it started."
facts: ["8 packages", "about 530 tests", "1 runtime dependency"]
diagram:
  nodes:
    - id: ui
      label: "React hooks"
      sub: "useSelector, useQueue"
      col: 0
      row: 0
      role: "Components read state through selectors and send commands with useQueue, which returns the command's handle so a click handler can await the result. Hooks take the store directly. A provider is only needed for named stores, tests or SSR."
    - id: store
      label: "Store"
      sub: "command queue"
      col: 1
      row: 0
      shape: core
      role: "Holds the state and runs queued commands one at a time. A command handler sets state and emits events. Every state change, every command start and finish, and every caught error goes out on the store's stream."
    - id: handlers
      label: "Event handlers"
      sub: "react with commands"
      col: 2
      row: 0
      role: "Run when the store emits an event. They can read state and queue commands but have no setState, so any reaction to a change goes back through the queue."
    - id: bus
      label: "Event bus"
      sub: "links stores"
      col: 0
      row: 1
      role: "Listens to the streams of the stores connected to it and passes chosen events to handlers that queue commands on other stores. In the example app it moves an order through order, payment, fulfilment and notification stores."
    - id: plugins
      label: "Plugins"
      sub: "effects, otel, persist"
      col: 1
      row: 1
      role: "Work from outside the store, through its stream. Effects run async work when an event fires and, by default, cancel it when a newer one arrives. OpenTelemetry turns commands into spans. Persist saves state after changes and restores it on load."
    - id: devtools
      label: "Devtools"
      sub: "timeline, causality"
      col: 2
      row: 1
      role: "Merge the streams of every connected store into one timeline and keep a bounded state history. The React panel shows the timeline, a causality graph built from the cause links, state diffs, and a tab for sending commands by hand."
  edges:
    - { from: ui, to: store, label: "command" }
    - { from: store, to: handlers, label: "event", kind: event }
    - { from: handlers, to: store, label: "command" }
    - { from: store, to: bus, label: "events", kind: event }
    - { from: bus, to: store }
    - { from: store, to: plugins, label: "stream", kind: event }
    - { from: store, to: devtools, label: "stream", kind: event }
decisions:
  - title: "Commands run one at a time"
    body: "Every change is a command in a queue, and the store runs them in order, one at a time, async handlers included. Event handlers can't set state, only queue more commands, so each change has one cause. The cost is that nothing is synchronous: state read right after queue() is still the old value, and calling flush() inside a handler throws instead of hanging as it did in 1.x."
    touches: ["ui", "store", "handlers"]
  - title: "Every change remembers its cause"
    body: "Each command and event carries a correlation id and the id of what caused it, including commands queued through the bus from another store, so an order that passes through four stores is one chain in the devtools. Linking stores went wrong once: in 1.x the OpenTelemetry plugin did it through global state and mixed up traces between users on a server. Now traces cross stores only through a registry you pass in."
    touches: ["store", "bus", "devtools"]
  - title: "Sealed means sealed"
    body: "Plugins and components get a sealed store: they can read state, open the stream and queue commands, nothing else. In 1.x the seal was only a type, and sealed.state.count = 999 changed the store with no event. 2.0 deep-freezes state outside production, so that line throws. Restoring saved state is the one write outside a command: persist pauses the queue and swaps the state in. The freeze doesn't reach Map, Set or class instances."
    touches: ["store", "plugins"]
  - title: "Failures are reported, not dropped"
    body: "In 1.x a command handler that threw published an event and stopped, and the caller never heard about it. In 2.0 queue() returns a handle that resolves to handled, failed, interrupted, invalid or discarded and never rejects, and every error the store catches goes to an onError callback, tagged with where it came from. The cost was a breaking release for all eight packages at once."
    touches: ["ui", "store", "plugins"]
---
