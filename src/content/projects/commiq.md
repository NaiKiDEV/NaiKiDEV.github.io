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
intro: "When state can be changed from anywhere, it's hard to answer why something changed. commiq borrows from event-driven backends. Commands wait in a queue, run one at a time, and every change goes out as an event, so the devtools can trace any update back to its cause."
facts: ["8 packages", "about 530 tests", "1 runtime dependency"]
diagram:
  nodes:
    - { id: ui, label: "UI", sub: "React hooks", col: 0, row: 0 }
    - { id: bus, label: "Event bus", sub: "links stores", col: 0, row: 1 }
    - { id: store, label: "Store", sub: "command queue", col: 1, row: 0, shape: core }
    - { id: plugins, label: "Plugins", sub: "devtools, otel, persist", col: 1, row: 1 }
    - { id: handlers, label: "Event handlers", sub: "react to events", col: 2, row: 0 }
    - { id: panel, label: "Devtools", sub: "timeline, causality", col: 2, row: 1 }
  edges:
    - { from: ui, to: store, label: "command" }
    - { from: store, to: handlers, label: "event", kind: event }
    - { from: handlers, to: store, label: "command" }
    - { from: bus, to: store, kind: event }
    - { from: store, to: plugins, label: "stream", kind: event }
    - { from: plugins, to: panel }
decisions:
  - title: "Commands run one at a time"
    body: "Events can only queue more commands, never change state themselves, so every change has one cause you can point to. Everything becomes asynchronous, and waiting on the queue from inside a handler throws instead of deadlocking."
    touches: ["ui", "store", "handlers"]
  - title: "Plugins get a sealed store"
    body: "Plugins can read state and queue commands but can't write state, and that's enforced at runtime, not only by types. Restoring saved state needed its own narrow path as a result."
    touches: ["store", "plugins"]
  - title: "State is read-only, errors have a channel"
    body: "Version 2 freezes state outside production and sends every failure to onError instead of dropping it. It was a breaking change across all packages."
    touches: ["store", "plugins", "panel"]
  - title: "One version for every package"
    body: "Each plugin takes the core as a peer dependency, so it can't end up watching a second copy of it. The cost is that all packages are released together."
    touches: ["store", "plugins", "bus"]
---
