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
      role: "About 69,000 real places sorted by population. A search takes the largest places inside the travel radius, up to 300 of them."
    - id: ui
      label: "Map and list"
      sub: "MapLibre, React"
      col: 0
      row: 1
      role: "Shows the ranked places on a map and in a list. The top 12 always show their score, and the rest appear as dots until you zoom in."
    - id: sw
      label: "Service worker"
      sub: "offline cache"
      col: 0
      row: 2
      role: "Makes the app work offline. The app shell is precached, map tiles come from the cache first, and the city list is served from the cache while a fresh copy loads."
    - id: core
      label: "Scoring"
      sub: "plain TypeScript"
      col: 1
      row: 0
      shape: core
      role: "Picks the candidates, scores every day from sunshine, comfort, cloud, rain and wind, and ranks each place by its best day in the window. None of it imports React."
    - id: hooks
      label: "Queries"
      sub: "TanStack Query"
      col: 1
      row: 1
      role: "Connect the UI to the scoring and keep forecasts fresh for two hours. Each query's key includes a hash of its candidate list, so a saved result can't be matched to the wrong places."
    - id: meteo
      label: "Open-Meteo"
      sub: "forecasts"
      col: 2
      row: 0
      shape: external
      role: "Forecasts, air quality, marine conditions, climate history and place search. Candidates go out 100 to a request, and a failed batch leaves gaps in the results instead of failing the search."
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
  - title: "Forecasts straight from the browser"
    body: "The browser calls Open-Meteo directly, with no key and no server in between. A search sends at most 300 places, 100 to a request, and one person stays far below the free daily limit, so a server would only add cost."
    touches: ["core", "meteo", "hooks", "cache"]
  - title: "Candidates from real places"
    body: "Candidates come from GeoNames' list of places with more than 5,000 people, so every result is somewhere you can name and travel to, which a grid of sample points can't promise. The list loads on demand and the service worker keeps a copy."
    touches: ["data", "core", "sw"]
  - title: "Scoring in plain TypeScript"
    body: "Picking candidates, scoring, ranking and trip planning are plain TypeScript with no React imports, and React only reaches them through the query hooks. Most of the tests run against that code alone, and a native app could reuse it as is."
    touches: ["core", "hooks", "ui"]
  - title: "Distance as a filter"
    body: "The score only measures weather. Distance decides which places are candidates, since each travel tier has a radius, and it breaks ties, but it never changes a score. That keeps the ranking easy to check: a higher score always means better weather."
    touches: ["core", "ui"]
---
