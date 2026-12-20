import type { Term } from "../types.ts";

const terms: readonly Term[] = [
  {
    id: "static-typing",
    term: "Static typing",
    aka: ["dynamic typing", "statically typed"],
    text: "Static typing checks the types of variables and expressions before the program runs, in a compiler or a separate type checker, so a mismatch is reported without executing any code. In dynamic typing, types are checked on values at run time, and a mismatch surfaces only when the code containing it executes.",
    see: ["type-inference", "structural-typing", "generics"],
  },
  {
    id: "type-inference",
    term: "Type inference",
    text: "The compiler working out a type the code doesn't write down, from an initialiser, a return statement or the context an expression is used in, while the program stays [[static-typing|statically typed]]. How far it reaches varies: TypeScript and Kotlin infer locally, and OCaml and Haskell infer whole functions, parameter types included.",
    see: ["generics", "structural-typing"],
  },
  {
    id: "generics",
    term: "Generics",
    aka: ["parametric polymorphism", "type parameter"],
    text: "Code written over type parameters, such as a list of T, so one definition serves many types and every use is checked with its actual type. Java and TypeScript erase the type arguments after checking, C# keeps them at run time, and Rust and C++ compile a separate copy for each type.",
    see: ["type-inference", "static-typing", "result-type"],
  },
  {
    id: "union-type",
    term: "Union type",
    text: "A type whose values can belong to any one of several listed types, such as a string or a number. Code can use only what every member has in common until a runtime check narrows the value to one member; when each member carries a literal tag, the union is a [[discriminated-union|discriminated union]].",
    see: ["structural-typing", "result-type"],
  },
  {
    id: "discriminated-union",
    term: "Discriminated union",
    aka: ["tagged union", "sum type", "variant type"],
    text: "A [[union-type|union type]] whose members each carry a tag, such as a field with a literal value or a constructor name, and checking the tag narrows the value to one member. The compiler can then check that every member is handled, so a new member is reported at each `switch` or `match` that misses it.",
    see: ["result-type", "static-typing"],
    pages: ["post:result-type-in-typescript"],
  },
  {
    id: "structural-typing",
    term: "Structural typing",
    aka: ["nominal typing"],
    text: "Typing that decides compatibility by shape: a value fits a type when it has the members the type requires, whatever it was declared as. TypeScript and Go interfaces work this way, while nominal typing in Java and C# accepts only the declared type or a declared subtype, even between classes with identical members.",
    see: ["static-typing", "union-type"],
  },
  {
    id: "immutability",
    term: "Immutability",
    aka: ["immutable"],
    text: "A value is immutable when it can't change after it is created; an update builds a new value and leaves the old one as it was. Code that holds a reference can rely on it never changing, so shared data needs no defensive copies or locks, and comparing references is enough to detect a change.",
    see: ["pure-function", "value-object", "race-condition"],
    pages: ["post:react-store-with-usesyncexternalstore"],
  },
  {
    id: "pure-function",
    term: "Pure function",
    aka: ["side effect", "referential transparency"],
    text: "A function whose result depends only on its arguments and which has no side effects: nothing observable happens besides returning the result, no I/O and no change to shared state or to its arguments. A call can therefore be replaced by its result, which is what makes caching or reordering calls safe.",
    see: ["immutability", "unit-test", "closure"],
  },
  {
    id: "closure",
    term: "Closure",
    aka: ["lexical closure"],
    text: "A function bundled with the variables of the scope it was defined in, which it keeps access to after that scope has returned. JavaScript, Python and C# capture the variables themselves rather than copies of their values, so a closure sees later changes and keeps what they reference alive.",
    see: ["pure-function", "immutability"],
  },
  {
    id: "result-type",
    term: "Result type",
    aka: ["Either"],
    text: "A return type holding either a success value or an error, so the caller must check which it holds before using the value. Unlike an unchecked exception, the failure is part of the signature; Rust's Result and Haskell's Either are built in, and in TypeScript it is usually written as a [[discriminated-union|discriminated union]].",
    see: ["union-type", "generics"],
    pages: ["post:result-type-in-typescript"],
  },
];

export default terms;
