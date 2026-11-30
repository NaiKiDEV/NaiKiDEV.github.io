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
intro: "Each tier of the cosmos produces the tier below it, fourteen tiers up from pebbles, and when growth slows you collapse everything into dark matter and start again stronger. There's no clicking; progress comes from what you build."
facts: ["14 tiers", "63 upgrades", "8 hours of offline progress"]
diagram:
  nodes:
    - { id: ui, label: "React UI", sub: "panels", col: 0, row: 0 }
    - { id: scene, label: "World", sub: "Phaser 4", col: 0, row: 1 }
    - { id: store, label: "Game store", sub: "Zustand", col: 1, row: 0, shape: core }
    - { id: economy, label: "Economy", sub: "pure functions", col: 1, row: 1 }
    - { id: loop, label: "Game loop", sub: "10 ticks a second", col: 2, row: 0 }
    - { id: save, label: "Save", sub: "localStorage", col: 2, row: 1, shape: store }
  edges:
    - { from: ui, to: store, label: "actions" }
    - { from: loop, to: store, label: "tick" }
    - { from: store, to: economy }
    - { from: store, to: scene, label: "events", kind: event }
    - { from: store, to: save }
decisions:
  - title: "The store owns the game, Phaser draws it"
    body: "React and Phaser never read each other directly. The scene hears about changes through a one-way event bus. That bus outlives scenes, so the scene has to guard against React mounting it twice."
    touches: ["store", "scene", "ui"]
  - title: "The economy ticks outside the canvas"
    body: "The game keeps running and saving whatever the renderer is doing, at the cost of two loops to reason about."
    touches: ["loop", "store", "scene"]
  - title: "One pure economy for everything"
    body: "The live tick, offline catch-up and the developer time-warp all call the same functions, which can be tested without the store. Offline progress is a stepped estimate rather than exact."
    touches: ["economy", "store", "loop"]
  - title: "Numbers bigger than JavaScript allows"
    body: "Everything uses break_eternity decimals, and buying many at once uses the geometric series instead of a loop. Saves need a custom serializer, and old saves repair themselves on load."
    touches: ["economy", "save"]
---
