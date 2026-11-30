---
title: "where-sunny"
summary: "Finds the sunniest places within reach over the next two weeks."
kind: "Web app"
order: 5
note: "Built mostly with AI."
stack: ["React", "MapLibre", "TanStack Query", "PWA"]
links:
  source: https://github.com/NaiKiDEV/where-sunny
shots:
  - src: /shots/where-sunny-3.webp
    width: 508
    height: 1100
    alt: "where-sunny on a phone: a map of scored places and a bottom sheet."
  - src: /shots/where-sunny-1.webp
    width: 508
    height: 1100
    alt: "A place on a phone in dark theme: a sun score of 94 and a 16-day forecast."
  - src: /shots/where-sunny-2.webp
    width: 508
    height: 1100
    alt: "The same place in light theme, scrolled to hour-by-hour sunshine and conditions."
intro: "Tell it where you are, how far you'll travel and when, and it ranks real places by how sunny they'll be, compared with staying home. It installs on your phone like an app."
facts: ["about 69,000 candidate places", "about 1,350 tests", "no backend"]
diagram:
  nodes:
    - id: data
      label: "City data"
      sub: "GeoNames"
      col: 0
      row: 0
      shape: store
      role: "69,188 places sorted by population. A search takes the largest places inside the travel radius, up to 300 of them."
    - id: ui
      label: "Map and list"
      sub: "MapLibre, React"
      col: 0
      row: 1
      role: "Shows the ranked places on a map and in a list. The top 12 always show their score. The rest appear as dots until you zoom in."
    - id: sw
      label: "Service worker"
      sub: "offline cache"
      col: 0
      row: 2
      role: "Makes the app work offline. The app shell is precached, map tiles come from the cache first and keep for 30 days, and the city list is served from the cache while a fresh copy loads."
    - id: core
      label: "Scoring"
      sub: "plain TypeScript"
      col: 1
      row: 0
      shape: core
      role: "Picks the candidates, scores every day from sunshine, comfort, cloud, rain and wind, and ranks each place by its best day in the window. 67 modules, none of them importing React."
    - id: hooks
      label: "Queries"
      sub: "TanStack Query"
      col: 1
      row: 1
      role: "Connect the UI to the scoring. Forecasts stay fresh for two hours. Each query's key includes a hash of its candidate list, so a saved result can't be matched to the wrong places."
    - id: meteo
      label: "Open-Meteo"
      sub: "forecasts"
      col: 2
      row: 0
      shape: external
      role: "Forecasts, air quality, marine conditions, climate history and place search. Candidates go out 100 to a request, all at once. A failed batch leaves gaps in the results instead of failing the search."
    - id: cache
      label: "IndexedDB"
      sub: "saved queries"
      col: 2
      row: 1
      shape: store
      role: "Keeps query results between visits. Forecasts are only restored if they're less than six hours old."
  edges:
    - { from: data, to: core }
    - { from: core, to: meteo, label: "batched" }
    - { from: hooks, to: core }
    - { from: hooks, to: cache }
    - { from: ui, to: hooks }
    - { from: sw, to: ui }
decisions:
  - title: "No backend"
    body: "Open-Meteo needs no key and accepts requests straight from the browser. A search sends at most 300 places, 100 to a request, and one person makes well under 50 requests a day against a free limit of 10,000. A server would only add cost. If the app gets popular, the plan is a thin caching server in front of Open-Meteo."
    touches: ["core", "meteo", "hooks", "cache"]
  - title: "Real cities, not a grid"
    body: "Candidates come from GeoNames' list of places with more than 5,000 people, so every result is somewhere you can name and travel to. A grid of sample points can't promise that. The cost is coverage: a sunny valley with no town in it won't show up. The list is 3 MB, so it loads on demand and the service worker keeps a copy."
    touches: ["data", "core", "sw"]
  - title: "Scoring has no React in it"
    body: "Picking candidates, scoring, ranking and trip planning are plain TypeScript with no React imports. About 870 of the project's 1,350 tests run against that code alone, and a native app could reuse it as is. React only reaches it through the query hooks."
    touches: ["core", "hooks", "ui"]
  - title: "Distance stays out of the score"
    body: "The score only measures weather. Distance decides which places are candidates, since each travel tier has a radius, and it breaks ties. It never changes a score. A blend of sunshine and distance would rank places in a way nobody could check."
    touches: ["core", "ui"]
---
