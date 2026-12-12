export const INTRO = [
  "A design token is a design decision stored as data, with a name, a value and a type. A build turns the token files into CSS custom properties for the web, variables for the design tool and resources for native platforms, so the design kit and the component library read every decision from the same source.",
  "The examples use the tokens of the box office design system.",
];

export const ANATOMY = [
  "The name says what the value is for, such as the background of a primary button. The value is a literal, such as a hex colour or a dimension in pixels, or a reference to another token. The type names the kind of value, such as colour, dimension or duration.",
  "Tools read the type to convert and present the value. A build writes a dimension in pixels for CSS and in density-independent pixels for Android, and a design tool offers colour tokens in its colour picker and font tokens in its text settings.",
  "A value becomes a token when several parts of the interface share the decision. A value used in one place, such as the position of one illustration, stays with the screen that uses it.",
];

export const TIERS = [
  "Each tier records a different decision and changes for a different reason. Primitive tokens list the values the system allows, such as the reds of the palette and the steps of the spacing scale. They change when the brand or a scale changes.",
  "Semantic tokens give those values roles, such as the action colour or the text on an action. Modes are defined at this tier: the page background points to a light neutral in light mode and a dark one in dark mode, and the components that use the page background don't need to know which.",
  "Component tokens give a role to one part of one component, such as the background of a selected seat. They let a component move to another role without changing that role for every other component.",
  "References point down the tiers, from component to semantic to primitive. A component token that points straight at a primitive, such as a button background set to one red of the palette, ignores the modes, because modes change the semantic tier.",
];

export const HOW_MANY = [
  "Two tiers, primitive and semantic, keep the token set small. Components read semantic tokens directly, so the mapping from a part to a role, such as the selected seat using the action colour, lives in the styles of each implementation. Changing it means editing the component library and the design kit separately.",
  "Three tiers move that mapping into the token files, and both implementations receive it from the build. The component tier costs size. It has a token for each styled property of each component, most of them point at a semantic token unchanged, and each one needs a name, documentation and a variable in the design kit.",
  "A middle option adds component tokens only where a component is themable or departs from its role, such as seat colours that the customer site styles differently from the box office app. The set stays smaller, and the system needs a rule for when a component gets tokens of its own.",
];

export const ALIASES = [
  "An alias is a token whose value is a reference to another token. The build follows the chain of references to a literal, so the primary button background, the action colour and the red it points to all end as the same hex value.",
  "Because the literal is stored once, at the end of the chain, pointing the action colour at another red changes every token that refers to it, and none of those tokens needs an edit.",
  "The token format requires tools to report an error when a reference names a token that doesn't exist, when a chain loops back on itself, or when the target's type doesn't match, because none of these yields a value.",
];

export const MODES = [
  "A mode gives some tokens a different value under a condition, such as dark mode or high contrast. A theme does the same for a brand or a product, such as staff tools with their own accent colour. Tools handle both the same way, as a set of values selected by an input and applied over the base tokens.",
  "Modes and themes multiply. Two themes with a light and a dark mode make four combinations, and each combination is another output to build and another set of colour pairs to check for contrast.",
];

export const FORMAT = [
  "The Design Tokens Community Group, a W3C community group, publishes a JSON format for tokens. Its first stable version, 2025.10, was published in October 2025 as a final community group report, which is not a W3C standard and is not on the W3C standards track. It has three modules: the format, colour values, and a resolver for modes and themes.",
  "A token is a JSON object with a `$value` and a `$type`, and the groups around it give it its path, such as `color.red.600`. A group can set `$type` once for every token in it. An alias is the target's path in braces, such as `{color.red.600}`. A colour value names its colour space and components, with an optional hex fallback, and a dimension is a number with a unit of px or rem.",
  "Modes and themes live in separate files. A resolver document lists the files that always apply and a modifier, such as a theme with light and dark contexts, each pointing to its own files. A build selects a context, merges the files in order and then resolves the aliases, so an alias in a component file can point to a semantic token that each mode file defines differently.",
];

export const CSS = [
  "For the web, the build writes each token as a CSS custom property named after its path, and puts the values of each mode under a selector, such as an attribute on the root element or a media query for the user's colour scheme. What varies is what happens to aliases.",
  "Resolving aliases at build time writes every property as a literal. Each value is readable where it is declared, and the [[c-dark|dark block]] repeats every token whose final value differs in dark mode, component tokens included. Because every property is a literal, the dark block works on any element, so one section of a page can use another mode.",
  "Keeping aliases writes them as `var()` references, and the dark block redefines only the semantic tokens. The browser substitutes a `var()` on the element that declares it and descendants inherit the result, so the dark block has to sit on the element that declares the chain, usually the root. A single section in another mode has to declare the component tokens again. Primitives also ship as properties, and tracing a value means following the chain in the browser's developer tools.",
];

export const NAMING = [
  "A token's path runs from general to specific. Component tokens usually start with the [[n-component|component]], followed by the [[n-variant|variant]], the [[n-property|property]] and the [[n-state|state]], as in the background of a hovered primary button. Semantic tokens start with a category and a role, as in the background of the action colour.",
  "Conventions differ in the order of the segments, in whether a state is its own segment or a suffix, and in abbreviations. Semantic and component names describe a role rather than a value, because a name such as red button stops being true when the action colour changes to teal.",
  "The build converts the path into each platform's convention: hyphens for [[p-css|CSS custom properties]], slashes for [[p-tool|design tool variables]], where they also form groups, underscores for [[p-android|Android resources]], whose names become fields of a generated class, and camel case for Swift.",
];

export const PLATFORMS = [
  "Design tools hold tokens as variables. Figma, for example, keeps variables in collections, gives a collection modes such as light and dark, and lets one variable refer to another, which matches the tiers and modes of the token files. A plugin or the tool's API keeps the variables and the files in step, in one direction or both.",
  "Native platforms get the tokens in their own formats. A build writes Android colour and dimension resources, with dark values in the night resource folder, and Swift constants or asset catalog colours with light and dark appearances for iOS. The token format maps px to dp on Android and to pt on iOS, and a rem value may have to become a fixed size where a platform has no equivalent. Style Dictionary is one example of a tool that builds every platform from one set of token files.",
];

export const SOURCE = [
  "The design kit and the component library stay in step when both are generated from the same token files. Teams differ in where those files are edited.",
  "In a repository, tokens change through pull requests and are reviewed and released with the component library, and the design tool's variables are updated from the files. A designer changes a value through a pull request, their own or an engineer's, and the variables follow when the sync runs.",
  "In the design tool, designers edit the variables directly and an export writes the token files for the build. Changes start where the design work happens, and review, history and versioning come from the tool or from a step that commits each export to the repository.",
  "Some teams edit in both places and sync in both directions, which needs a rule for two edits to the same token.",
];
