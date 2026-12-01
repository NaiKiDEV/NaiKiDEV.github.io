---
title: "From Dust"
summary: "An incremental game about growing a star system out of dust."
kind: "Game"
order: 3
stack: ["Phaser 4", "React", "Zustand", "TypeScript"]
shots:
  - src: /shots/from-dust-1.webp
    width: 1920
    height: 1200
    alt: "A dense orbital system of stars, planets and nebulae."
  - src: /shots/from-dust-2.webp
    width: 1280
    height: 800
    alt: "The synergy web: colour-coded upgrade nodes joined by lines."
  - src: /shots/from-dust-3.webp
    width: 1100
    height: 1100
    alt: "A rebuilt orbital system inside a violet halo after a collapse."
  - src: /shots/from-dust-4.webp
    width: 1280
    height: 800
    alt: "The doctrines skill tree."
intro: "You start with a trickle of mass and build a chain of fourteen tiers, from pebbles up to the Monad, each producing the one below it. When growth slows you collapse into dark matter and start again stronger. There's nothing to click for resources, and the game catches up on up to eight hours away."
facts: ["14 tiers", "63 upgrades", "8 hours of offline progress"]
diagram:
  nodes:
    - id: ui
      label: "React UI"
      sub: "HUD panels"
      col: 0
      row: 0
      role: "The resource readout, the chain of tiers with ×1, ×10, ×100 and max buying, the synergy web, the doctrine tree and the collapse screen. Panels read the store through hooks and change it only by calling its actions."
    - id: loop
      label: "Game loop"
      sub: "10 ticks a second"
      col: 0
      row: 1
      role: "A requestAnimationFrame loop inside a React hook. It adds up frame time and calls the store's tick once 100 ms have passed, passing the real elapsed time."
    - id: save
      label: "Save"
      sub: "localStorage"
      col: 0
      row: 2
      shape: store
      role: "Zustand's persist middleware writes the state to one key, from-dust-save-v4, on every change. On load it turns the numbers back into Decimals and runs the time you were away, up to 8 hours, through the economy."
    - id: store
      label: "Game store"
      sub: "Zustand"
      col: 1
      row: 0
      shape: core
      role: "The only copy of the game: mass, how many of each tier you own and have bought, dark matter, and which upgrades you own. Every action writes new objects and then emits a signal on the event bus."
    - id: economy
      label: "Economy"
      sub: "pure functions"
      col: 1
      row: 1
      role: "advance() moves the chain one step: each tier adds to the one below and pebbles shed mass. simulate() repeats it. Prices grow with units bought, not units owned, so a tier flooded by production from above stays affordable."
    - id: bus
      label: "EventBus"
      sub: "Phaser emitter"
      col: 2
      row: 0
      role: "Carries names, not data: state, build, upgrade, supernova, collapse and reset. The world scene listens to all of them, and the app shell listens for collapse to close its screen."
    - id: scene
      label: "World"
      sub: "Phaser 4"
      col: 2
      row: 1
      role: "Draws the mass core and one orbit per tier, with up to six bodies on each. When a signal arrives it reads the store and adds or removes bodies. Between signals it only animates."
  edges:
    - { from: ui, to: store, label: "actions" }
    - { from: loop, to: store, label: "tick" }
    - { from: store, to: save }
    - { from: store, to: economy }
    - { from: store, to: bus, label: "signals", kind: event }
    - { from: bus, to: scene, kind: event }
    - { from: scene, to: store, label: "getState()" }
decisions:
  - title: "The store owns the game, Phaser only draws it"
    body: "All game state lives in one Zustand store. React reads it through hooks and changes it through actions. Phaser never gets data pushed to it: the store emits a bare signal on a shared event bus and the scene reads what it needs with getState(). The bus outlives scenes and StrictMode mounts the game twice in development, so every scene handler checks an alive flag first."
    touches: ["store", "bus", "scene", "ui"]
  - title: "The economy ticks outside the canvas"
    body: "A requestAnimationFrame loop in a React hook calls the store's tick every 100 ms, and Phaser's own loop only animates, so the economy runs whatever the canvas is doing. The cost is two clocks. A collapse has to pause both: the store stops for 1.5 seconds and the scene holds its sync until the 0.6-second implosion lands. A hidden tab pauses requestAnimationFrame too, so coming back pays the whole gap in one big tick."
    touches: ["loop", "store", "scene"]
  - title: "One economy for live play, offline and time-warp"
    body: "advance() moves the whole chain one step, and the live tick calls it once. Loading a save calls simulate(), which runs it 120 times over the time you were away, up to 8 hours, and the developer time-warp uses the same code. A fixed step count keeps loading fast, but 8 hours is 4 minutes a step, and the chain compounds less in big steps, so time away earns less than playing."
    touches: ["economy", "store", "loop", "save"]
  - title: "Numbers bigger than JavaScript allows"
    body: "Mass, tier counts, prices and dark matter are break_eternity.js Decimals, which go far past the 1.8e308 limit of a normal number. Buying ×10, ×100 or max uses the geometric series, one formula instead of a loop. The cost is that every number is an object: arithmetic is method calls, and saves need a custom serializer, with a repair step on load for fields that come back as plain numbers."
    touches: ["economy", "save"]
---
