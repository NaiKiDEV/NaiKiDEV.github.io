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
      role: "Adds one key and its value. It makes no AbortController and hands down its parent's signal and deadline, so there's nothing to cancel. A lookup checks this key first, then asks the parent."
    - id: timeout
      label: "withTimeout"
      sub: "8 s for the request"
      col: 2
      row: 0
      shape: core
      role: "Has its own AbortController and a timer. It aborts when the parent aborts, when cancel() is called, or at the deadline with DeadlineExceeded. In Node the timer is unref'd, so it doesn't keep the process alive."
    - id: cancel
      label: "withCancel"
      sub: "stopped by hand"
      col: 1
      row: 1
      role: "Has its own AbortController and listens for its parent's abort. cancel() removes that listener and aborts with Canceled, or with the reason you pass. A second call does nothing."
    - id: step
      label: "withTimeout"
      sub: "asks for 10 s"
      col: 2
      row: 1
      role: "One step inside the request. It asks for 10 seconds, but the parent's deadline comes first, so withDeadline hands back a withCancel child: no timer of its own, and the parent's deadline."
    - id: apis
      label: "AbortSignal APIs"
      sub: "fetch, streams, listeners"
      col: 2
      row: 2
      shape: external
      role: "Anything that accepts an AbortSignal. fetch, Node's stream pipeline and addEventListener get ctx.signal directly, with no adapter in between."
  edges:
    - { from: bg, to: value }
    - { from: value, to: timeout }
    - { from: value, to: cancel }
    - { from: timeout, to: step, label: "abort", kind: event }
    - { from: step, to: apis, label: "signal", kind: event }
    - { from: cancel, to: apis, kind: event }
decisions:
  - title: "Built on AbortSignal"
    body: "A context's signal is a real AbortSignal, so fetch, stream pipelines and addEventListener take it with no adapter. withCancel and withTimeout each make an AbortController and listen once for the parent's abort, which is how cancellation moves down the tree. That listener stays until the child is cancelled or times out, so a child that finishes quietly under a long-lived parent leaves it behind. Every withCancel and withTimeout needs cancel() in a finally block."
    touches: ["timeout", "step", "cancel", "apis"]
  - title: "A child can't outlive its parent's deadline"
    body: "Deadlines are epoch milliseconds, and withTimeout is withDeadline counted from now. If the parent's deadline is earlier, withDeadline returns a plain withCancel child with the parent's deadline and no timer of its own. A step that asks for 10 seconds inside an 8 second request gets what's left of the 8, and nothing tells it."
    touches: ["timeout", "step"]
  - title: "Values under typed symbol keys"
    body: "createKey<T>() returns a Symbol branded with T, so ctx.value(key) comes back as T | undefined without a cast, and two keys with the same name never collide. withCancel and withTimeout reuse their parent's lookup, so a read only walks the chain of withValue contexts until it finds the key or reaches background(). A context can't list what it holds, and every read has to handle undefined."
    touches: ["value", "bg", "step"]
  - title: "Go's sentinel errors as abort reasons"
    body: "A manual cancel aborts with context.Canceled and an expired deadline with context.DeadlineExceeded, as in Go. A child aborts with its parent's reason, so code further down can tell a timeout from a cancel with ===. The cost: both errors are single objects, and an app that loads both the ESM and the CommonJS build gets two of each, which no longer compare equal."
    touches: ["timeout", "step", "cancel", "apis"]
---
