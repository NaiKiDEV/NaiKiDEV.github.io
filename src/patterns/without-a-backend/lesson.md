---
title: "An app without a backend"
summary: "A frontend that talks straight to a public API, with the query cache as its data layer and IndexedDB keeping that cache across reloads."
area: "frontend"
topics: [caching, structure, http]
order: 4
intro: "When the data an app needs is public, it can get a long way without a server of its own. This is how I set one up: plain domain code in `core/`, one module that talks to the API, hooks that own the query keys, and a query cache saved to IndexedDB so the app opens with data even offline. The example ranks towns around a home city by how sunny the next three days look."
windows: [preview, editor, calls, wire, panel]
panel: { title: "Storage" }
introFocus: [preview, panel]
columns: ["Components", "Hooks", "Core", "API"]
parts: []
files:
  - core/places.ts
  - core/score.ts
  - core/rank.ts
  - core/climate.ts
  - api/open-meteo.ts
  - hooks/keys.ts
  - hooks/use-sunny-places.ts
  - hooks/use-last-year.ts
  - components/SunnyPlaces.tsx
  - components/PlaceRow.tsx
  - app/providers.tsx
  - app/main.tsx
steps:
  - title: "Nothing of my own to run"
    body: |
      All the weather comes from Open-Meteo. It's free, needs no API key and sends CORS headers, so the browser can call it directly.

      With no key to hide and nothing to keep per user, a server of mine would only pass requests through. So the app is a set of static files, and every request goes from the browser straight to the API.
    detail: |
      The towns ship with the app as a plain array in `core/places.ts`. In the real version that list is tens of thousands of places, and it's still just a JSON file next to the code.
    focus: [preview, wire]
    file: "api/open-meteo.ts"
    lines: [[5, 8]]
    play: first-load
  - title: "One request for every place"
    body: |
      Open-Meteo takes comma-separated latitudes and longitudes and answers with one location per pair, in the same order. `fetchForecasts` sends home and every candidate in one request and maps the answer back by position.
    detail: |
      Because the mapping is by position, `locations` checks that the count matches. If fewer locations came back, every score after the gap would belong to the wrong town. With a few hundred candidates I split them into chunks of about a hundred and send those in parallel.
    focus: [wire, editor]
    file: "api/open-meteo.ts"
    lines: [[23, 37], [54, 58]]
    play: first-load
  - title: "Core is plain functions"
    body: |
      `core/` holds what the app knows about sunshine. `scoreDay` turns one day's forecast into a number from 0 to 100, `bestDay` picks the best of the next three, and `rankPlaces` sorts the candidates. None of it imports React or calls `fetch`.
    detail: |
      I test these with plain arrays: a few days in, a number out. In Calls the core column only shows up after the data has arrived. It never starts a request.
    focus: [editor, calls]
    file: "core/score.ts"
    lines: [[33, 47]]
    play: switch-home
  - title: "Hooks own the keys"
    body: |
      `useSunnyPlaces` asks the query cache for `forecastKey(home.id)` and runs `rankPlaces` on whatever comes back. The key is the address of the answer, so it names everything the request depends on. The candidates follow from the home, so the home's id and the number of days are enough.
    detail: |
      `staleTime` says how long an answer counts as current. Forecasts get two hours, so going back to a home I've already looked at is a read from memory. Last year's sunshine doesn't change, so its `staleTime` is `Infinity`.
    focus: [editor, calls]
    file: "hooks/use-sunny-places.ts"
    lines: [[18, 32]]
    play: switch-back
  - title: "Components only render"
    body: |
      `SunnyPlaces` keeps the chosen home in state and hands it to the hooks. `PlaceRow` gets a score, a day and a difference to home, and lays them out. Neither of them knows there's an API.
    detail: |
      The one thing a row decides is the word to show while there's no score: loading, offline or failed. That comes straight from the query's status.
    focus: [preview, calls]
    file: "components/PlaceRow.tsx"
    lines: [[26, 44]]
    play: switch-home
  - title: "The cache goes to IndexedDB"
    body: |
      `PersistQueryClientProvider` saves the query cache whenever it changes and reads it back when the app starts. I give it an async persister over `idb-keyval`, so the whole cache sits under one IndexedDB key. Storage shows what's in it right now.
    detail: |
      Only successful queries from families I know are saved. I also set `gcTime` to `Infinity` on the client: a restored query has nothing watching it yet, and if it got collected it would vanish from storage at the next save. What gets dropped is decided in one place, the prune.
    focus: [panel, editor]
    file: "app/providers.tsx"
    lines: [[45, 66]]
    play: reload
  - title: "Opening with no network"
    body: |
      Offline, the start looks the same. The forecast is still inside its two hours, so the list renders from storage and nothing waits on the network.
    detail: |
      When a query does need the network while the browser is offline, TanStack Query pauses it instead of failing it and runs it once the connection is back. The rows show "Offline" from that paused state.
    focus: [preview, panel]
    file: "app/providers.tsx"
    lines: [[73, 89]]
    play: reload-offline
  - title: "Each family has its own age"
    body: |
      A saved forecast is useful for a few hours. Last year's sunshine is right for a year. `pruneClient` drops every query older than its family's restore age, so opening the app eight hours later brings back the sunshine and leaves the forecasts out.
    detail: |
      I'd rather show "Offline" next to each town than a score for weather that has already happened. When the connection comes back, the paused query runs and the scores fill in. Families that aren't listed are never restored.
    focus: [panel, preview]
    file: "app/providers.tsx"
    lines: [[18, 21], [29, 33]]
    play: later
  - title: "Caps and the buster"
    body: |
      Each family also has a maximum number of entries. `pruneClient` keeps the newest ones on every save and every restore, so after looking at four homes there are three forecasts in storage. Clicking around can't make it grow.
    detail: |
      The `buster` is a version saved next to the cache. When I change the shape of what a query returns, I bump it, and the next start throws the old cache away instead of handing old data to new code.
    focus: [panel, editor]
    file: "app/providers.tsx"
    lines: [[34, 42], [82, 82]]
    play: four-homes
  - title: "Where I'd stop"
    body: |
      This works because the data is public, free, and fine to fetch from every browser. I'd add a backend once one of those stops being true: an API that needs a secret key, a rate limit shared by all users, or a paid plan billed to the app.
    detail: |
      Some features need a server even with the same data. Push notifications when a saved place turns sunny, the same saved places on two devices, or scores worked out once for many people. Until then, a static host and the browser's storage are enough.
    focus: [editor, panel]
---
