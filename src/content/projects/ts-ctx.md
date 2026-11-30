---
title: "ts-ctx"
summary: "Go's context package for TypeScript, built on AbortSignal."
kind: "Library"
order: 7
stack: ["TypeScript", "AbortSignal", "npm"]
links:
  source: https://github.com/NaiKiDEV/ts-ctx
  docs: https://naikidev.github.io/ts-ctx
  npm: https://www.npmjs.com/package/@naikidev/ts-ctx
shots:
  - src: /shots/ts-ctx-1.webp
    width: 1920
    height: 1200
    alt: "ts-ctx docs: a request handler that times out after five seconds and cancels its fetch."
  - src: /shots/ts-ctx-2.webp
    width: 1280
    height: 800
    alt: "ts-ctx docs on using a context inside a React effect."
  - src: /shots/ts-ctx-3.webp
    width: 1280
    height: 800
    alt: "The ts-ctx docs introduction."
intro: "Go passes one context down a call chain to carry cancellation, deadlines and request values. ts-ctx does the same in TypeScript, and every context exposes a real AbortSignal, so fetch, streams and event listeners work with it as they are."
facts: ["about 150 lines", "no dependencies", "published on npm"]
diagram:
  nodes:
    - { id: bg, label: "background()", sub: "root", col: 0, row: 0 }
    - { id: value, label: "withValue", sub: "request ID", col: 1, row: 0 }
    - { id: listener, label: "Listeners", sub: "removed on cancel", col: 1, row: 1 }
    - { id: timeout, label: "withTimeout", sub: "5 s budget", col: 2, row: 0, shape: core }
    - { id: fetch, label: "fetch", sub: "ctx.signal", col: 2, row: 1, shape: external }
  edges:
    - { from: bg, to: value }
    - { from: value, to: timeout }
    - { from: timeout, to: fetch, label: "abort", kind: event }
    - { from: timeout, to: listener, label: "abort", kind: event }
decisions:
  - title: "Each context has its own AbortController"
    body: "Cancelling a parent cancels every child, and each context still hands out a plain AbortSignal. The link to the parent is only removed when you call cancel(), so call it in a finally block."
    touches: ["timeout", "fetch", "listener"]
  - title: "A child never outlives its parent's deadline"
    body: "If the parent's deadline is earlier, the child inherits it. A timeout is just a deadline counted from now."
    touches: ["value", "timeout"]
  - title: "Typed keys"
    body: "Values are stored under keys that carry their type, so reading one needs no cast, and a child can override its parent's value."
    touches: ["bg", "value"]
---
