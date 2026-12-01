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
intro: "Menus, HUDs, dialogue boxes and halftone screen transitions for web games. To use it for real I built Void Signal, a small arena survival game, and the game decides what goes into the kit."
facts: ["17 components", "250 tests", "no runtime dependencies in the core"]
diagram:
  nodes:
    - id: showcase
      label: "Showcase"
      sub: "component gallery"
      col: 0
      row: 0
      role: "A Vite app with the tokens, a gallery of every component, a playground for the wipe and a mock title screen. Every page change runs through a halftone wipe."
    - id: game
      label: "Void Signal"
      sub: "the test game"
      col: 0
      row: 1
      role: "An arena survival game on a Canvas 2D engine. Every menu, HUD readout and modal on top of it comes from the kit, and each screen has its own wipe."
    - id: react
      label: "React bindings"
      sub: "React 19"
      col: 1
      row: 0
      role: "17 components plus hooks for menus, dialogue text and screen transitions. Most components only set class names. Menus turn key presses into reducer actions, and one provider runs the wipe for the whole app."
    - id: logic
      label: "Interaction logic"
      sub: "pure reducers"
      col: 2
      row: 0
      role: "Menu navigation and the dialogue typewriter, with no DOM and no framework. Menus wrap around and skip disabled items, and the typewriter pauses after a full stop."
    - id: halftone
      label: "Halftone engine"
      sub: "SVG"
      col: 2
      row: 1
      shape: core
      role: "Draws dot ramps as SVG and caches them. A wipe slides a strip of them across the screen, a reveal masks a single element with one, and images can be printed as dots on a canvas."
    - id: tokens
      label: "Design tokens"
      sub: "CSS variables"
      col: 0
      row: 2
      role: "Colours, fonts, corner notches, easing and layers as CSS variables. Tailwind utilities, the wipe's ink and the game's canvas renderer all read the same values."
    - id: skins
      label: "Component skins"
      sub: "plain CSS"
      col: 1
      row: 2
      role: "A stylesheet for every component, in one cascade layer, usable without React or a build step. Corners are cut with clip-path instead of rounded, so focus rings are drawn inside the cut."
  edges:
    - { from: showcase, to: react }
    - { from: game, to: react, label: "snapshots" }
    - { from: react, to: logic, label: "actions" }
    - { from: react, to: halftone, label: "transition" }
    - { from: react, to: skins, label: "class names" }
    - { from: tokens, to: skins }
decisions:
  - title: "A framework-free core"
    body: "The core package is plain stylesheets, menu navigation as a pure reducer and the screen wipe as a class, with no runtime dependencies. React sits on top as a thin layer, so the styles and logic work the same with or without it."
    touches: ["react", "logic", "skins"]
  - title: "A pre-drawn halftone strip"
    body: "A wipe is one strip: a dot ramp, a solid block the size of the window and a second ramp. The ramps are SVGs drawn once and cached, and the animation only moves the strip with a transform, so the sweep stays on the compositor. Reduced motion gets a short fade."
    touches: ["halftone", "react"]
  - title: "Components from game features"
    body: "Components arrive with the game feature that needed them: abilities brought cooldown rings and tooltips, and the upgrade screens brought the skill tree, tabs and cards. Pieces that start inside the game move into the kit once they hold up, so the kit only has what a real game has used."
    touches: ["game", "react", "skins"]
  - title: "HUD snapshots from the game"
    body: "The simulation runs outside React at 60 steps a second. Each frame the game builds a HUD snapshot rounded to what the screen shows, like whole hit points and whole seconds. If nothing visible changed it returns the previous object, and React skips the render."
    touches: ["game", "react"]
---
