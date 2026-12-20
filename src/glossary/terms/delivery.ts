import type { Term } from "../types.ts";

const terms: readonly Term[] = [
  {
    id: "continuous-integration",
    term: "Continuous integration",
    aka: ["CI"],
    text: "A practice in which developers merge their work into a shared mainline at least daily, and an automated build and test run checks every merge, so integration problems surface while changes are small. The abbreviation CI is also used for the automated build pipeline itself, whether or not changes are merged that often.",
    see: ["continuous-delivery", "feature-flag", "flaky-test"],
  },
  {
    id: "continuous-delivery",
    term: "Continuous delivery",
    aka: ["CD", "continuous deployment"],
    text: "A practice that keeps software releasable at all times: every change that passes the automated pipeline produces a build that could go to production, and releasing it is a business decision made by a person. Continuous deployment removes that decision, and every change that passes the pipeline goes to production automatically.",
    see: ["continuous-integration", "feature-flag", "canary-release"],
  },
  {
    id: "container",
    term: "Container",
    text: "A process, or group of processes, that the kernel restricts in what it can see and use (namespaces and cgroups on Linux), running on a filesystem made of a [[container-image|container image]] plus a writable layer of its own. Unlike a virtual machine, it shares the host's kernel, so it starts faster but is less isolated.",
  },
  {
    id: "container-image",
    term: "Container image",
    aka: ["image", "image layer", "Docker image", "OCI image"],
    text: "The read-only package a [[container|container]] runs from: a stack of filesystem layers, each a set of file changes, and a configuration that says how to run it. Every part is stored by the digest of its content, so an image's digest names exactly one image, while a tag is a name that can be moved.",
    pages: ["tool:docker", "sheet:docker-images"],
  },
  {
    id: "infrastructure-as-code",
    term: "Infrastructure as code",
    aka: ["IaC"],
    text: "The practice of defining servers, networks and other infrastructure in files kept in version control and applying them with a tool, instead of creating and changing resources by hand. Declarative tools such as Terraform take a description of the desired end state and work out the changes needed to reach it.",
    see: ["configuration-drift", "continuous-delivery"],
    pages: ["tool:terraform"],
  },
  {
    id: "configuration-drift",
    term: "Configuration drift",
    aka: ["drift"],
    text: "Divergence of a system's real configuration from what its definition declares, or between systems meant to be identical, caused by changes made outside the normal process, such as manual edits. Declarative [[infrastructure-as-code|infrastructure as code]] tools detect it by reading the real resources, and applying the definition again reverts it.",
    pages: ["tool:terraform"],
  },
  {
    id: "blue-green-deployment",
    term: "Blue-green deployment",
    text: "A release method with two production environments, one live and one idle: the new version goes to the idle one, then the [[load-balancer|load balancer]] or router moves all traffic to it at once. The old one stays ready for a rollback, and as both usually share a database, each [[schema-migration|schema migration]] must work with both versions.",
    see: ["canary-release", "feature-flag"],
  },
  {
    id: "canary-release",
    term: "Canary release",
    aka: ["canary deployment", "canary"],
    text: "Releasing a new version to a small share of traffic or users first, comparing its error rate and latency with the current version's, and widening the share in steps while it stays healthy. A bad release reaches few users and is rolled back by routing traffic away from it.",
    see: ["blue-green-deployment", "feature-flag", "slo"],
  },
  {
    id: "feature-flag",
    term: "Feature flag",
    aka: ["feature toggle", "feature switch"],
    text: "A switch, read at runtime from configuration or a flag service, that turns a code path on or off without deploying new code, for everyone or for chosen users. It separates deploying code from releasing a feature, at the cost of conditional code that has to be removed when the flag is retired.",
    see: ["continuous-integration", "continuous-delivery", "canary-release"],
  },
  {
    id: "semantic-versioning",
    term: "Semantic versioning",
    aka: ["SemVer"],
    text: "A version numbering scheme, major.minor.patch, in which a release raises the major number for an incompatible change to the public API, the minor number for backward-compatible additions, and the patch number for backward-compatible fixes. Version ranges in package managers rely on it, and versions below 1.0.0 carry no stability promise.",
    pages: ["guide:running-a-design-system", "blueprint:microfrontend-dependencies"],
  },
  {
    id: "observability",
    term: "Observability",
    text: "How well a system's internal state can be inferred from the data it emits, such as logs, metrics and [[distributed-tracing|traces]], including for questions nobody anticipated when the instrumentation was added. Monitoring, by contrast, checks for failure conditions chosen in advance, though in practice the two words often name the same tools.",
    see: ["slo", "correlation-id"],
  },
  {
    id: "distributed-tracing",
    term: "Distributed tracing",
    aka: ["trace", "span"],
    text: "Recording a request's path through a distributed system as a trace: a tree of spans, each timing one operation and naming its parent, all sharing a trace id that is passed on with every call. Unlike a [[correlation-id|correlation id]], which only groups records, a trace also shows timing and which call caused which.",
    see: ["observability", "latency"],
  },
  {
    id: "correlation-id",
    term: "Correlation id",
    aka: ["request id", "causation id"],
    text: "An id carried by every message, log entry and call that belongs to one operation, such as an incoming request or a business process, so they can be matched and found together. Event-driven systems often add a causation id, the id of the message that directly caused each one.",
    see: ["distributed-tracing", "observability", "process-manager"],
    pages: ["post:correlation-ids"],
  },
  {
    id: "slo",
    term: "Service level objective",
    aka: ["SLO", "SLI", "SLA", "error budget"],
    text: "A target value for a service level indicator (SLI), a measured property of a service such as the share of requests that succeed, over a time window. The failure the target still allows is the error budget, and a service level agreement (SLA) is a contract that attaches consequences to missing a target.",
    see: ["observability", "latency"],
  },
];

export default terms;
