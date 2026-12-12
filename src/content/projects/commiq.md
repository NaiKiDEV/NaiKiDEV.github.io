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
intro: "When any code can change state, it's hard to say why something changed. commiq runs commands from a queue one at a time, sends every change out as an event, and records what caused each one, so the devtools can trace an update back to where it started."
facts: ["8 packages", "about 530 tests", "1 runtime dependency"]
diagram:
  nodes:
    - id: ui
      label: "React hooks"
      sub: "React"
      col: 0
      row: 0
      role: "Components read state through selectors and send commands through a hook. Each command returns a handle, so a click handler can await the result."
    - id: store
      label: "Store"
      sub: "command queue"
      col: 1
      row: 0
      shape: core
      role: "Holds the state and runs queued commands one at a time. Command handlers set state and emit events, and every change, command and caught error goes out on the store's stream."
    - id: handlers
      label: "Event handlers"
      sub: "reactions"
      col: 2
      row: 0
      role: "Run when the store emits an event. They can read state and queue commands but can't set state, so every reaction goes back through the queue."
    - id: bus
      label: "Event bus"
      sub: "links stores"
      col: 0
      row: 1
      role: "Listens to the stores connected to it and passes chosen events to handlers that queue commands on other stores. In the example app it moves an order through order, payment, fulfilment and notification stores."
    - id: plugins
      label: "Plugins"
      sub: "extensions"
      col: 1
      row: 1
      role: "Work from outside the store, through its stream. Effects run async work when an event fires, OpenTelemetry turns commands into spans, and the persist plugin saves state and restores it on load."
    - id: devtools
      label: "Devtools"
      sub: "timeline"
      col: 2
      row: 1
      role: "Merge the streams of every connected store into one timeline. The React panel shows that timeline, a causality graph built from the cause links, state diffs, and a tab for sending commands by hand."
  edges:
    - { from: ui, to: store, label: "command" }
    - { from: store, to: handlers, label: "event", kind: event }
    - { from: handlers, to: store, label: "command" }
    - { from: store, to: bus, label: "events", kind: event }
    - { from: bus, to: store }
    - { from: store, to: plugins, label: "stream", kind: event }
    - { from: store, to: devtools, label: "stream", kind: event }
decisions:
  - title: "A queue of commands"
    body: "Every change is a command in a queue, and the store runs them one at a time, async handlers included. Event handlers can't set state, they can only queue more commands, so every change has exactly one cause."
    touches: ["ui", "store", "handlers"]
  - title: "Cause links on every event"
    body: "Each command and event carries a correlation id and the id of what caused it, even across stores linked by the bus. An order passing through four stores is one chain in the devtools. OpenTelemetry links stores through a registry you pass in, so traces from different users on a server stay apart."
    touches: ["store", "bus", "devtools"]
  - title: "A sealed store for plugins"
    body: "Plugins and components get a sealed store: they can read state, open the stream and queue commands, nothing else. Outside production the state is deep-frozen, so a direct write throws instead of changing the store without an event. Restoring saved state is the one exception, where the persist plugin pauses the queue and swaps the state in."
    touches: ["store", "plugins"]
  - title: "A handle for every command"
    body: "Queuing a command returns a handle that resolves to one of five outcomes: handled, failed, interrupted, invalid or discarded. It never rejects, so a caller always learns how its command ended. Every error the store catches goes to one error callback, tagged with where it came from."
    touches: ["ui", "store", "plugins"]
---
