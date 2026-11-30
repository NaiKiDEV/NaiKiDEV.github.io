---
title: "gdui"
summary: "A UI kit for game interfaces, tested by building a small arena survival game with it."
kind: "UI kit and game"
order: 4
stack: ["TypeScript", "React", "Tailwind"]
shots:
  - src: /shots/void-signal-1.webp
    width: 1920
    height: 1132
    alt: "The Lab: a grid of pink upgrade nodes in Void Signal."
  - src: /shots/void-signal-2.webp
    width: 1280
    height: 849
    alt: "Choosing one of three upgrade cards at level 10, during wave 12."
  - src: /shots/void-signal-3.webp
    width: 1280
    height: 1097
    alt: "The gdui component gallery with notched buttons, panels and halftone cards."
intro: "Menus, HUDs, dialogue and halftone screen transitions for web games. Void Signal exists to use the kit for real; pieces that prove themselves in the game get promoted into the library."
facts: ["17 components", "about 230 tests", "0 runtime dependencies in the core"]
diagram:
  nodes:
    - { id: core, label: "Core", sub: "no dependencies", col: 0, row: 0, shape: core }
    - { id: react, label: "React bindings", sub: "thin layer", col: 1, row: 0 }
    - { id: screens, label: "Game screens", sub: "React", col: 1, row: 1 }
    - { id: showcase, label: "Showcase", sub: "component gallery", col: 2, row: 0 }
    - { id: gamestore, label: "Game store", sub: "snapshots", col: 2, row: 1 }
    - { id: loop, label: "Simulation", sub: "fixed step, seeded", col: 2, row: 2 }
  edges:
    - { from: react, to: core }
    - { from: showcase, to: react }
    - { from: screens, to: react }
    - { from: screens, to: gamestore, label: "subscribe" }
    - { from: gamestore, to: loop }
decisions:
  - title: "A core without a framework"
    body: "Interaction logic like menu navigation lives in the core as plain reducers, and React is a thin layer on top. Every component exists twice, as a CSS skin and as a React component."
    touches: ["core", "react", "showcase"]
  - title: "Transitions only animate transform"
    body: "The halftone wipe runs on the Web Animations API and only moves transform, so it stays on the compositor. It can be cancelled and respects reduced motion."
    touches: ["core", "react"]
  - title: "The game runs outside React"
    body: "The HUD reads snapshots that reuse unchanged parts and round cooldowns, so it animates without re-rendering every simulation frame. Keeping those snapshots stable is manual work."
    touches: ["screens", "gamestore"]
  - title: "Same seed, same game"
    body: "A fixed timestep and a seeded random generator make every run repeatable, which makes the simulation testable. On very slow devices the game slows down instead of skipping ahead."
    touches: ["gamestore", "loop"]
---
