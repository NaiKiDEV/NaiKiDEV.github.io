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
intro: "You start with a trickle of mass and build a chain of fourteen tiers, from pebbles up to the Monad, each producing the one below it. When growth slows you collapse into dark matter and start again stronger. There's nothing to click for resources, and the game keeps growing for up to eight hours while you're away."
facts: ["14 tiers", "63 upgrades", "8 hours of offline progress"]
diagram:
  nodes:
    - id: ui
      label: "React UI"
      sub: "HUD panels"
      col: 0
      row: 0
      role: "Shows resources, the chain of tiers with bulk buying, the synergy web, the doctrine tree and the collapse screen. Panels read the store through hooks and change it only through its actions."
    - id: loop
      label: "Game loop"
      sub: "React hook"
      col: 0
      row: 1
      role: "A requestAnimationFrame loop inside a React hook. It adds up frame time and ticks the store ten times a second with the real time that passed."
    - id: save
      label: "Save"
      sub: "localStorage"
      col: 0
      row: 2
      shape: store
      role: "Zustand's persist middleware saves the state on every change. On load it rebuilds the big numbers and runs the time you were away, up to 8 hours, through the economy."
    - id: store
      label: "Game store"
      sub: "Zustand"
      col: 1
      row: 0
      shape: core
      role: "The only copy of the game: mass, the tiers you own and have bought, dark matter and upgrades. Every action writes new objects and then emits a signal on the event bus."
    - id: economy
      label: "Economy"
      sub: "pure functions"
      col: 1
      row: 1
      role: "Moves the chain one step at a time: each tier adds to the one below and pebbles shed mass. Prices grow with units bought, not units owned, so a tier flooded by production from above stays affordable."
    - id: bus
      label: "Event bus"
      sub: "Phaser events"
      col: 2
      row: 0
      role: "Carries short signals like build, upgrade or collapse, with no data attached. The world scene listens to all of them, and the app shell listens for collapse to close its screen."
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
    - { from: scene, to: store }
decisions:
  - title: "One store behind React and Phaser"
    body: "All game state lives in one Zustand store. React reads it through hooks and changes it through actions. Phaser never gets data pushed to it: the store emits a bare signal on a shared event bus and the scene reads what it needs, so there's only ever one copy of the game."
    touches: ["store", "bus", "scene", "ui"]
  - title: "A tick loop outside Phaser"
    body: "A requestAnimationFrame loop in a React hook ticks the store ten times a second, and Phaser's own loop only animates. The economy keeps running whatever the canvas is doing. A collapse pauses both until its implosion animation lands."
    touches: ["loop", "store", "scene"]
  - title: "One step function for live and offline play"
    body: "One function moves the whole chain a single step. The live tick calls it once, and loading a save splits the time you were away, up to 8 hours, into a fixed number of steps, so loading time doesn't depend on how long you were away. Offline progress follows the same rules as live play because it runs the same code."
    touches: ["economy", "store", "loop", "save"]
  - title: "Numbers past JavaScript's limit"
    body: "Mass, tier counts, prices and dark matter are break_eternity.js Decimals, which go far past the largest normal JavaScript number. Buying x10, x100 or max uses the geometric series, one formula instead of a loop. Saves use a custom serializer that turns them back into Decimals on load."
    touches: ["economy", "save"]
---
