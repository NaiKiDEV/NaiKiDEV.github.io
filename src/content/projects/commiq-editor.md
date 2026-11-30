---
title: "commiq-editor"
summary: "A desktop app that puts my terminals, HTTP client, database tools and notes in one window."
kind: "Desktop app"
order: 1
stack: ["Electron", "React", "TypeScript", "xterm.js", "MCP"]
links:
  source: https://github.com/NaiKiDEV/commiq-editor
shots:
  - src: /shots/commiq-editor-1.webp
    width: 1920
    height: 1200
    alt: "commiq-editor with a terminal, an HTTP client and a regex tester side by side."
  - src: /shots/commiq-editor-2.webp
    width: 1280
    height: 800
    alt: "commiq-editor kanban board for a sprint."
  - src: /shots/commiq-editor-3.webp
    width: 1280
    height: 800
    alt: "A terminal calling commiq-editor's built-in mock server, next to its request log."
  - src: /shots/commiq-editor-4.webp
    width: 1280
    height: 800
    alt: "commiq-editor HTTP client sending a JSON request."
intro: "I was tired of switching between a terminal, an HTTP client, a database tool and a notes app all day, so I put them in one window as panels you can split and tab. It wraps tools that already exist instead of rewriting them."
facts: ["43 panel types", "3 MCP servers for coding agents", "12 written decision records"]
diagram:
  nodes:
    - id: panels
      label: "Panels"
      sub: "React"
      col: 0
      row: 0
      role: "Each tab is a tree of splits, and every leaf is one of 43 panel types. Opening, closing and splitting go through the workspace store. Most panels fetch their own data from the main process directly."
    - id: stores
      label: "State"
      sub: "commiq stores"
      col: 0
      row: 1
      shape: core
      role: "Three stores: workspace, terminal and browser. They hold what exists and its status, and run commands one at a time. When a panel closes, the event bus queues the commands that kill its terminal and close its browser view."
    - id: xterm
      label: "xterm.js"
      sub: "terminal view"
      col: 0
      row: 2
      role: "Draws terminal output with its WebGL renderer. It owns the screen buffer, so the stores never see the output."
    - id: preload
      label: "Preload bridge"
      sub: "contextBridge"
      col: 1
      row: 1
      role: "The only way from the renderer to the main process. It exposes one object, window.electronAPI, with 25 namespaces. The renderer has no Node access of its own."
    - id: mcp
      label: "MCP servers"
      sub: "boards, whiteboard, mocks"
      col: 2
      row: 0
      shape: box
      role: "Let coding agents work with the app: 78 tools across a whiteboard, a mock server and kanban boards, served over HTTP on localhost. Whiteboard and board changes are pushed to the open panel. Mock server changes reload the running server."
    - id: main
      label: "Main process"
      sub: "IPC handlers"
      col: 2
      row: 1
      role: "Does everything that needs Node: terminals, databases, Docker, SSH, HTTP requests and the browser views. 202 IPC channels in 26 areas."
    - id: native
      label: "Native"
      sub: "node-pty, web views, DB drivers"
      col: 2
      row: 2
      shape: external
      role: "node-pty runs every terminal and docker exec session, and better-sqlite3 handles SQLite. Both are compiled against Electron's own headers."
  edges:
    - { from: panels, to: stores, label: "commands" }
    - { from: stores, to: preload, label: "control" }
    - { from: preload, to: main, label: "IPC" }
    - { from: main, to: native }
    - { from: main, to: xterm, label: "terminal output" }
    - { from: mcp, to: main, label: "tool calls" }
    - { from: main, to: panels, label: "pushed changes", kind: event }
decisions:
  - title: "Electron as the runtime"
    body: "I needed real terminals and embedded web pages in the same window. Electron was the only runtime that did both well, with node-pty for terminals and WebContentsView for pages. Tauri is lighter, but embedding several web views was still immature there. Electron uses more memory, and node-pty has to be rebuilt for each Electron version or the app crashes. It's the most fragile dependency."
    touches: ["main", "native", "preload"]
  - title: "Terminal output skips the state layer"
    body: "commiq runs commands one at a time, and a busy terminal produces thousands of output chunks a second. Sending them through the stores would hold everything else up. The stores only track which terminals exist and their status. Output goes from the PTY over IPC straight into xterm.js, so a terminal's state lives in two places: its metadata in the store, its screen in xterm.js."
    touches: ["stores", "preload", "main", "xterm"]
  - title: "Browser panels are native views"
    body: "Embedded pages use WebContentsView. The webview tag has security problems and BrowserView is deprecated. A WebContentsView isn't part of the page, so the renderer measures each browser panel whenever its size changes and sends the bounds to the main process, which places the view over the panel."
    touches: ["panels", "main", "native"]
  - title: "The layout is the only source of truth"
    body: "Hidden panels used to stay mounted in the background. That caused ghost tabs, panels jumping between splits, and two notes panels sharing state. Now every open panel is a pane in the layout tree, and closing one destroys it. You can't park a panel and bring it back later, which is fine, because shell sessions and web pages are cheap to recreate."
    touches: ["panels", "stores"]
---
