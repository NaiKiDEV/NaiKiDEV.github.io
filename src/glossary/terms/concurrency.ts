import type { Term } from "../types.ts";

const terms: readonly Term[] = [
  {
    id: "concurrency",
    term: "Concurrency",
    aka: ["parallelism"],
    text: "Having several tasks in progress over the same period, interleaved on one processor or run simultaneously on several. Parallelism is the narrower case of executing at the same instant, on separate cores or machines, so a single-threaded [[event-loop|event loop]] gives concurrency without parallelism.",
    see: ["race-condition", "mutex", "async-await"],
  },
  {
    id: "race-condition",
    term: "Race condition",
    aka: ["race"],
    text: "A defect in which the result depends on the timing or interleaving of concurrent operations, so the program behaves correctly in some orderings and wrongly in others. Check-then-act is a common form, where a condition one task checked is changed by another before the first acts on it.",
    see: ["lost-update", "mutex", "optimistic-locking"],
  },
  {
    id: "deadlock",
    term: "Deadlock",
    text: "A state in which each task in a group waits for a resource held by another member, so none can ever proceed. It requires all four Coffman conditions (mutual exclusion, hold and wait, no preemption, circular wait), so taking [[mutex|locks]] in one global order prevents it.",
    see: ["pessimistic-locking", "race-condition", "timeout"],
  },
  {
    id: "mutex",
    term: "Mutex",
    full: "mutual exclusion",
    aka: ["lock"],
    text: "A synchronisation primitive that only one thread or task can hold at a time, so that a critical section, code touching shared state, never runs in two of them at once. Others that try to take it wait until it is released, and tasks that take several locks in different orders can [[deadlock|deadlock]].",
    see: ["race-condition", "pessimistic-locking", "concurrency"],
  },
  {
    id: "event-loop",
    term: "Event loop",
    aka: ["run loop", "message loop"],
    text: "A loop that waits for events, such as finished I/O or expired timers, and runs the callback queued for each one to completion before taking the next, letting one thread handle many concurrent operations. Nothing else on that thread runs meanwhile, so long synchronous work delays every other callback and, in a browser, rendering.",
    see: ["promise", "async-await", "concurrency"],
  },
  {
    id: "promise",
    term: "Promise",
    aka: ["future", "deferred"],
    text: "An object standing for the result of an unfinished operation, which settles once, fulfilled with a value or rejected with an error, and passes the outcome to callbacks attached to it. Languages with both names, such as C++ and Scala, call the read-only side the future and the side that sets the result the promise.",
    see: ["async-await", "event-loop", "cancellation"],
  },
  {
    id: "async-await",
    term: "async/await",
    aka: ["async", "await"],
    text: "Syntax for writing asynchronous code in sequential style: an `async` function returns a [[promise|promise]] or similar task, and `await` suspends it until a result is ready without blocking the thread. Other code may run and change shared state at any `await`, so a check made before one may no longer hold after it.",
    see: ["event-loop", "cancellation", "race-condition"],
  },
  {
    id: "cancellation",
    term: "Cancellation",
    aka: ["cooperative cancellation"],
    text: "Telling work that has already started to stop, because its result is no longer needed or its [[deadline|deadline]] has passed. It is usually cooperative: the caller signals through a token such as an `AbortSignal` or a Go context, and the work checks it and stops itself, so code that never checks keeps running.",
    see: ["timeout", "async-await", "promise"],
    pages: ["post:cancelling-async-work", "post:cancellation-trees", "sheet:cancellation"],
  },
  {
    id: "backpressure",
    term: "Backpressure",
    aka: ["back pressure", "flow control"],
    text: "Feedback from a consumer to its producer when the consumer can't keep up, which makes the producer slow down or pause instead of filling an ever-growing buffer. Without it, data from a faster producer is either dropped or queued until memory runs out; TCP's flow control is one built-in form.",
    see: ["rate-limiting", "message-broker", "throttle"],
  },
  {
    id: "debounce",
    term: "Debounce",
    aka: ["debouncing"],
    text: "Delaying a function until a set quiet period has passed since its last call, so a burst of calls produces one run, after the burst ends. Unlike [[throttle|throttling]], it doesn't run at all while calls keep arriving; a leading-edge variant runs on the first call instead and ignores the rest of the burst.",
    see: ["cancellation", "rate-limiting"],
  },
  {
    id: "throttle",
    term: "Throttle",
    aka: ["throttling"],
    text: "Limiting a function to run at most once per set interval however often it is called, so a continuous stream of calls produces evenly spaced runs. Unlike [[debounce|debouncing]], it keeps running while calls continue; for APIs the word is also used for [[rate-limiting|rate limiting]] requests on the server.",
    see: ["backpressure"],
  },
];

export default terms;
