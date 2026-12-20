import type { Term } from "../types.ts";

const terms: readonly Term[] = [
  {
    id: "unit-test",
    term: "Unit test",
    aka: ["solitary test", "sociable test"],
    text: "An automated test of a small part of a program that runs in memory, without a database or network. What counts as the unit varies: one class or function with its collaborators replaced by [[test-double|test doubles]] (a solitary test), or a behaviour exercised through several real objects (a sociable test).",
    see: ["integration-test", "test-pyramid", "tdd"],
  },
  {
    id: "integration-test",
    term: "Integration test",
    text: "A test that checks that separately written parts work together, across a boundary that a [[unit-test|unit test]] would replace with a stand-in. Usage varies: narrow integration tests cover one boundary, such as data access code against a real database, while broad ones run several real components or services and shade into [[end-to-end-test|end-to-end tests]].",
    see: ["contract-testing", "test-pyramid", "test-double"],
  },
  {
    id: "end-to-end-test",
    term: "End-to-end test",
    aka: ["E2E test"],
    text: "A test that exercises a running system the way a user or client would, through its UI or public API, with its own components real; teams differ on whether third-party services are stubbed. It catches wiring and configuration faults that narrower tests miss, and is usually the slowest and [[flaky-test|flakiest]] kind of test.",
    see: ["integration-test", "test-pyramid", "contract-testing"],
  },
  {
    id: "test-double",
    term: "Test double",
    aka: ["mock", "stub", "fake", "spy"],
    text: "A stand-in for a real dependency in a test. Gerard Meszaros, who coined the term, names kinds including a stub that returns canned answers, a spy that also records its calls, a mock that checks calls against expectations set beforehand and a fake, a working lightweight version; \"mock\" is often used for all of them.",
    see: ["unit-test", "contract-testing", "dependency-injection"],
  },
  {
    id: "test-pyramid",
    term: "Test pyramid",
    aka: ["testing pyramid"],
    text: "A guideline for balancing a test suite: many fast [[unit-test|unit tests]] at the base, fewer service or [[integration-test|integration tests]] in the middle, and few slow [[end-to-end-test|end-to-end tests]] at the top. Mike Cohn described it in Succeeding with Agile (2009); alternatives such as the testing trophy put more weight on integration tests.",
    see: ["flaky-test", "code-coverage", "contract-testing"],
  },
  {
    id: "flaky-test",
    term: "Flaky test",
    aka: ["flakiness"],
    text: "A test that both passes and fails on the same code, because its result depends on something the test doesn't control, such as timing, test order, shared state, the network or the clock. Because a failure no longer means the code is broken, the test stops working as a regression check.",
    see: ["end-to-end-test", "race-condition"],
  },
  {
    id: "tdd",
    term: "Test-driven development",
    aka: ["TDD", "red-green-refactor"],
    text: "Writing code in short cycles of red, green, refactor: write a test for the next small behaviour and see it fail, write the least code that passes it, then clean up the design while the tests stay green. Kent Beck developed the modern practice and described it in Test-Driven Development: By Example.",
    see: ["unit-test", "property-based-testing", "code-coverage"],
  },
  {
    id: "property-based-testing",
    term: "Property-based testing",
    aka: ["property test", "generative testing"],
    text: "Testing a property that must hold for all inputs, such as that decoding an encoded value returns the original, by checking it against many generated inputs and shrinking any failure to a minimal case. The approach comes from QuickCheck, the Haskell library by Koen Claessen and John Hughes.",
    see: ["unit-test", "invariant"],
  },
  {
    id: "contract-testing",
    term: "Contract testing",
    aka: ["consumer-driven contracts", "contract test", "Pact"],
    text: "Checking that a provider and its consumers agree on the interface between them by testing each side alone against a shared contract, instead of running them together. In consumer-driven contracts, as with Pact, each consumer's tests record the interactions it relies on, and the provider's build replays them against the real provider.",
    see: ["integration-test", "end-to-end-test", "test-double"],
  },
  {
    id: "code-coverage",
    term: "Code coverage",
    aka: ["test coverage", "line coverage", "branch coverage"],
    text: "The share of a program's code that a test suite executes, usually counted in lines, statements or branches. It shows which code no test runs, but not whether the tests check what the covered code does, which mutation testing measures by introducing small faults.",
    see: ["unit-test", "test-pyramid", "tdd"],
  },
];

export default terms;
