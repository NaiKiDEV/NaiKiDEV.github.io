---
title: "An app without a backend"
summary: "A frontend that talks straight to a public API, with the query cache as its data layer and IndexedDB keeping that cache across reloads."
area: "frontend"
topics: [caching, structure, http]
order: 4
intro: "An app without a backend is a set of static files whose code calls a public API straight from the browser. The query cache does the work a server's data layer would: it keeps each answer under a key, decides when an answer is old enough to fetch again, and is saved to IndexedDB so the app opens with data even offline. The example ranks towns around a home city by how sunny the next three days look."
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
  - title: "Calling the API from the browser"
    body: |
      All the weather comes from Open-Meteo. It's free, needs no API key and sends CORS headers, so the browser can call it directly.

      With no key to hide and nothing to keep per user, a server of mine would only pass requests through. The app is therefore a set of static files, and every request goes from the browser straight to the API.
    detail: |
      The towns ship with the app as a plain array in `core/places.ts`. In the real version that list is tens of thousands of places, and it's still a JSON file next to the code.
    focus: [preview, wire]
    file: "api/open-meteo.ts"
    lines: [[5, 8]]
    play: first-load
  - title: "All places in one request"
    body: |
      Open-Meteo takes comma-separated latitudes and longitudes and answers with one location per pair, in the same order. `fetchForecasts` sends home and every candidate in one request and maps the answer back by position.
    detail: |
      Because the mapping is by position, `locations` checks that the count matches. If fewer locations came back, every score after the gap would belong to the wrong town. With a few hundred candidates I split them into chunks of about a hundred and send those in parallel.
    focus: [wire, editor]
    file: "api/open-meteo.ts"
    lines: [[23, 37], [54, 58]]
    play: first-load
  - title: "Domain code in core"
    body: |
      `core/` holds what the app knows about sunshine. `scoreDay` turns one day's forecast into a number from 0 to 100, `bestDay` picks the best of the next three, and `rankPlaces` sorts the candidates. None of it imports React or calls `fetch`.
    detail: |
      The functions take plain arrays and return numbers, so a test builds a few days by hand and checks the score. Core runs only on data the hooks already hold, so nothing in it starts a request.
    focus: [editor, calls]
    file: "core/score.ts"
    lines: [[33, 47]]
    play: switch-home
  - title: "Query keys and families"
    body: |
      `useSunnyPlaces` asks the query cache for `forecastKey(home.id)` and runs `rankPlaces` on whatever comes back. The cache stores each answer under its key, so the key names everything the request depends on. The candidates follow from the home, so the home's id and the number of days are enough.

      The first part of the key, `"forecasts"`, is its family: the kind of data, shared by the forecast of every home. Last year's sunshine is in the `"climate"` family. The rules for what gets saved to IndexedDB are set per family.
    detail: |
      `staleTime` says how long an answer counts as current. Forecasts get two hours, so going back to a home I've already looked at is a read from memory. Last year's sunshine doesn't change, so its `staleTime` is `Infinity`.
    focus: [editor, calls]
    file: "hooks/use-sunny-places.ts"
    lines: [[18, 32]]
    play: switch-back
  - title: "Components render hook results"
    body: |
      `SunnyPlaces` keeps the chosen home in state and hands it to the hooks. `PlaceRow` gets a score, a day and a difference to home, and lays them out. Neither imports the API module, so the data source can change without touching them.
    detail: |
      The one thing a row decides is the word shown in place of a score: "Loading", "Offline" or "No forecast". It picks the word from flags the hook derives from the query's fetch status.
    focus: [preview, calls]
    file: "components/PlaceRow.tsx"
    lines: [[26, 44]]
    play: switch-home
  - title: "Saving the cache to IndexedDB"
    body: |
      `PersistQueryClientProvider` saves the query cache whenever it changes and reads it back when the app starts. I give it an async persister over `idb-keyval`, so the whole cache sits under one IndexedDB key.
    detail: |
      Only successful queries from the listed families are saved. The client's `gcTime` is `Infinity` because a restored query has no component watching it yet; if it were garbage-collected, the next save would drop it from storage. That leaves `pruneClient`, which runs on every save and restore, as the one place that decides what is dropped.
    focus: [panel, editor]
    file: "app/providers.tsx"
    lines: [[45, 66]]
    play: reload
  - title: "Opening with no network"
    body: |
      An offline start restores the same cache as an online one. The forecast is still inside its two hours, so the list renders from storage and no query waits on the network.
    detail: |
      When a query does need the network while the browser is offline, TanStack Query pauses it instead of failing it and runs it once the connection is back. While it's paused, the rows show "Offline".
    focus: [preview, panel]
    file: "app/providers.tsx"
    lines: [[73, 89]]
    play: reload-offline
  - title: "Restore age per family"
    body: |
      A saved forecast is useful for a few hours, while last year's sunshine stays right for a year. Each family has a restore age, the oldest an entry can be and still come back: six hours for forecasts, a year for climate. `pruneClient` drops every query older than that, so opening the app eight hours later brings back the sunshine and leaves the forecasts out.
    detail: |
      I'd rather show "Offline" next to each town than a score for weather that has already happened. When the connection comes back, the paused query runs and the scores fill in. Families that aren't listed are never restored.
    focus: [panel, preview]
    file: "app/providers.tsx"
    lines: [[18, 21], [29, 33]]
    play: later
  - title: "Entry limits and the buster"
    body: |
      Each family also has a maximum number of entries: three forecasts and eight climate entries. `pruneClient` keeps the newest ones on every save and every restore, so after four homes there are three forecasts in storage, and the saved cache never holds more than eleven queries.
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
      Some features need a server even with the same data: push notifications when a saved place turns sunny, the same saved places on two devices, or scores worked out once for many people.
    focus: [editor, panel]
---
