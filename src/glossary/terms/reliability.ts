import type { Term } from "../types.ts";

const terms: readonly Term[] = [
  {
    id: "retry",
    term: "Retry",
    text: "A second or later attempt at an operation that failed or timed out, made on the assumption that the failure was temporary. After a [[timeout|timeout]] the first attempt may have taken effect, so a retry is safe only when the operation is [[idempotency|idempotent]].",
    see: ["exponential-backoff", "jitter", "circuit-breaker"],
    pages: ["sheet:retries"],
  },
  {
    id: "exponential-backoff",
    term: "Exponential backoff",
    aka: ["backoff"],
    text: "A [[retry|retry]] schedule in which the delay before each attempt grows by a constant factor, usually doubling, up to a maximum. Retrying less and less often gives an overloaded service room to recover, and adding [[jitter|jitter]] stops clients that failed at the same moment from retrying in step.",
    see: ["thundering-herd", "circuit-breaker", "rate-limiting"],
    pages: ["sheet:retries"],
  },
  {
    id: "jitter",
    term: "Jitter",
    text: "Randomness added to a wait, most often the delay before a [[retry|retry]], so clients that failed at the same moment spread out their next attempts instead of retrying in step. In networking the same word means the variation in packet delay.",
    see: ["exponential-backoff", "thundering-herd", "latency"],
    pages: ["sheet:retries"],
  },
  {
    id: "timeout",
    term: "Timeout",
    text: "A limit on how long a caller waits for an operation before giving up, so that an unresponsive dependency can't keep it waiting indefinitely. An expired timeout says nothing about the outcome, because the operation may have succeeded, or may still succeed after the caller gives up.",
    see: ["deadline", "retry", "cancellation"],
    pages: ["post:cancellation-trees"],
  },
  {
    id: "deadline",
    term: "Deadline",
    aka: ["deadline propagation"],
    text: "A fixed point in time by which an operation must finish, unlike a [[timeout|timeout]], which is a length of time counted from when it is set. Passed down to every call the operation makes, it lets nested calls share the time that remains instead of each starting a full timeout.",
    see: ["cancellation", "retry"],
    pages: ["post:cancellation-trees"],
  },
  {
    id: "circuit-breaker",
    term: "Circuit breaker",
    text: "A guard on calls to a dependency: after enough failures it opens and rejects calls at once for a cooling-off period, then lets a trial call through to test whether the dependency has recovered. Failing fast spares callers a [[timeout|timeout]] on every call and stops them adding load to a failing service.",
    see: ["retry", "exponential-backoff", "rate-limiting"],
  },
  {
    id: "rate-limiting",
    term: "Rate limiting",
    aka: ["rate limiter"],
    text: "Capping how many requests a client may make in a period of time and rejecting or delaying the rest, so that one caller can't use up a service's capacity. Common algorithms are the token bucket, which allows short bursts, and fixed or sliding windows that count requests per interval.",
    see: ["throttle", "backpressure", "circuit-breaker"],
  },
  {
    id: "thundering-herd",
    term: "Thundering herd",
    aka: ["cache stampede", "dogpile effect"],
    text: "A spike of load when many clients or processes respond to the same event at the same moment, such as reconnecting or retrying after the same outage. A cache stampede is the same effect when a popular [[cache|cache]] entry expires and every request that misses it recomputes the value at the same time.",
    see: ["jitter", "cache-aside", "stale-while-revalidate"],
    pages: ["sheet:retries"],
  },
];

export default terms;
