---
title: "ts-ctx"
summary: "Go's context package for TypeScript, built on AbortSignal."
kind: "Library"
order: 7
stack: ["TypeScript", "AbortSignal", "Vitest"]
links:
  source: https://github.com/NaiKiDEV/ts-ctx
  docs: https://naikidev.github.io/ts-ctx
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
intro: "In Go, one context gets passed down a call chain and carries cancellation, a deadline and request values. ts-ctx does the same in TypeScript. Contexts form a tree, cancelling one cancels everything derived from it, and each one exposes a plain AbortSignal, so fetch, streams and event listeners take it as it is."
facts: ["about 150 lines", "no runtime dependencies", "21 tests"]
diagram:
  nodes:
    - id: bg
      label: "background()"
      sub: "root"
      col: 0
      row: 0
      role: "The root of every tree. It's a single shared context whose signal never aborts and which holds no values."
    - id: value
      label: "withValue"
      sub: "request ID"
      col: 1
      row: 0
      role: "Adds one key and its value. It has nothing to cancel and passes down its parent's signal and deadline. A lookup checks this key first, then asks the parent."
    - id: timeout
      label: "withTimeout"
      sub: "request timeout"
      col: 2
      row: 0
      shape: core
      role: "Has its own abort controller and a timer. It aborts when its parent aborts, when it's cancelled, or when the deadline passes. In Node the timer doesn't keep the process alive."
    - id: cancel
      label: "withCancel"
      sub: "stopped by hand"
      col: 1
      row: 1
      role: "Has its own abort controller and listens for its parent's abort. Cancelling it removes that listener and aborts with Canceled or a reason you pass, and a second call does nothing."
    - id: step
      label: "withTimeout"
      sub: "step timeout"
      col: 2
      row: 1
      role: "One step inside the request. It asks for 10 seconds, but the parent's deadline comes first, so it gets a plain cancellable child with the parent's deadline and no timer of its own."
    - id: apis
      label: "AbortSignal APIs"
      sub: "web APIs"
      col: 2
      row: 2
      shape: external
      role: "Anything that accepts an AbortSignal. fetch, Node streams and event listeners take the context's signal directly, with no adapter in between."
  edges:
    - { from: bg, to: value }
    - { from: value, to: timeout }
    - { from: value, to: cancel }
    - { from: timeout, to: step, label: "abort", kind: event }
    - { from: step, to: apis, label: "signal", kind: event }
    - { from: cancel, to: apis, kind: event }
decisions:
  - title: "A tree of AbortSignals"
    body: "A context's signal is a real AbortSignal, so fetch, stream pipelines and event listeners take it with no adapter. Each cancellable context makes its own AbortController and listens once for its parent's abort, which is how cancellation moves down the tree. Cancelling a context when its work ends removes that listener."
    touches: ["timeout", "step", "cancel", "apis"]
  - title: "Deadlines inherited from the parent"
    body: "A timeout is a deadline counted from now. If the parent's deadline comes first, the child takes the parent's deadline and gets no timer of its own, so a step that asks for 10 seconds inside an 8 second request only gets what's left of the 8."
    touches: ["timeout", "step"]
  - title: "Typed symbol keys for values"
    body: "A key is a Symbol branded with its value's type, so a lookup returns that type or undefined without a cast, and two keys with the same name never collide. A lookup walks up the chain of value contexts until it finds the key or reaches the root."
    touches: ["value", "bg", "step"]
  - title: "Go's errors as abort reasons"
    body: "A manual cancel aborts with Canceled and an expired deadline with DeadlineExceeded, as in Go. A child aborts with its parent's reason, so code further down can tell a timeout from a cancel with a plain equality check."
    touches: ["timeout", "step", "cancel", "apis"]
---
