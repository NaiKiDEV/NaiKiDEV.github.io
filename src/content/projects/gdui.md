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
facts: ["17 components", "250 tests", "0 runtime dependencies in the core"]
diagram:
  nodes:
    - id: showcase
      label: "Showcase"
      sub: "component gallery"
      col: 0
      row: 0
      role: "A Vite app with four pages: the tokens, a gallery of every component, a playground with knobs for the wipe, and a mock title screen. Every page change runs through a halftone wipe."
    - id: game
      label: "Void Signal"
      sub: "the test game"
      col: 0
      row: 1
      role: "An arena survival game. A Canvas 2D engine steps 60 times a second, and every menu, HUD readout and modal on top of it comes from the kit. Each screen has its own wipe: a radial burst into a run, a drop on death."
    - id: react
      label: "React bindings"
      sub: "@gdui/react"
      col: 1
      row: 0
      role: "17 components for React 19, plus hooks for menus, dialogue text and screen transitions. Most components only set .gdui-* class names. Menus turn key presses into reducer actions, and one provider owns the wipe for the whole app."
    - id: logic
      label: "Interaction logic"
      sub: "pure reducers"
      col: 2
      row: 0
      role: "Menu navigation and the dialogue typewriter, with no DOM and no framework. The menu reducer moves next, previous, first and last, wraps around and skips disabled items. The typewriter shows 40 characters a second and pauses after a full stop."
    - id: halftone
      label: "Halftone engine"
      sub: "SVG ramps, Web Animations"
      col: 2
      row: 1
      shape: core
      role: "Draws dot ramps as SVG on a rotated lattice and keeps the last 20 as data URIs. A wipe slides a strip of them across the screen, a reveal moves one over a single element as a mask, and images can be printed as dots on a canvas."
    - id: tokens
      label: "Design tokens"
      sub: "CSS custom properties"
      col: 0
      row: 2
      role: "Colours, fonts, corner notches, easing and z-layers as --gdui-* variables. A Tailwind v4 bridge turns them into utilities like bg-accent, the wipe reads its ink from them, and the game's canvas renderer reads the same colours through resolveToken."
    - id: skins
      label: "Component skins"
      sub: "17 .gdui-* stylesheets"
      col: 1
      row: 2
      role: "Plain CSS for every component, in one cascade layer, usable without React or a build step. Corners are cut with clip-path instead of rounded, so focus rings are drawn inside the cut."
  edges:
    - { from: showcase, to: react }
    - { from: game, to: react, label: "snapshots" }
    - { from: react, to: logic, label: "actions" }
    - { from: react, to: halftone, label: "transition" }
    - { from: react, to: skins, label: "class names" }
    - { from: tokens, to: skins, label: "--gdui-*" }
decisions:
  - title: "A core without a framework"
    body: "The core package has no runtime dependencies: 17 plain .gdui-* stylesheets, menu navigation as a pure reducer, and the screen wipe as a class. React sits on top as a thin layer. Every component exists twice, as a stylesheet and as a React wrapper, and I keep the two in step by hand. Only React has bindings so far."
    touches: ["react", "logic", "skins"]
  - title: "A wipe slides one pre-drawn strip"
    body: "A wipe is one strip: a dot ramp, a solid block the size of the window, and a second ramp. The ramps are SVGs drawn once and cached, and the Web Animations API only moves the strip with transform, so the sweep stays on the compositor. The cost is that the dots are baked in and can't grow or change while the strip moves. Reduced motion gets a 150 ms fade."
    touches: ["halftone", "react"]
  - title: "The game decides what goes in"
    body: "Components arrive with the game feature that needed them. Abilities brought AbilityButton, CooldownRing and Tooltip, and the upgrade screens brought SkillTree, Tabs, Ticker and Card. StatChip and Banner started inside the game and moved into the kit once they held up. The kit only has what one game has needed: there are no form controls, so the showcase builds its own sliders."
    touches: ["game", "react", "skins"]
  - title: "The HUD only renders when it changes"
    body: "The simulation runs outside React at 60 fixed steps a second. Each frame the game builds a HUD snapshot rounded to what the screen shows: whole hit points, whole seconds, cooldowns in 40 steps. If nothing visible changed it returns the previous object, and useSyncExternalStore skips the render. Keeping those references stable is manual, and every new HUD field needs its own comparison."
    touches: ["game", "react"]
---
