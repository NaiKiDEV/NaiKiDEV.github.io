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
facts: ["43 panel types", "3 MCP servers for coding agents"]
diagram:
  nodes:
    - id: panels
      label: "Panels"
      sub: "React"
      col: 0
      row: 0
      role: "Each tab is a tree of splits, and every leaf is one of 43 panel types. Opening, closing and splitting go through the workspace store, and most panels fetch their own data from the main process."
    - id: stores
      label: "State"
      sub: "commiq"
      col: 0
      row: 1
      shape: core
      role: "Workspace, terminal and browser stores hold what's open and its status, and run commands one at a time. When a panel closes, the event bus queues the commands that kill its terminal and close its browser view."
    - id: xterm
      label: "xterm.js"
      sub: "terminal view"
      col: 0
      row: 2
      role: "Draws terminal output with WebGL. It owns the screen buffer, so the stores never see the output."
    - id: preload
      label: "Preload bridge"
      sub: "IPC bridge"
      col: 1
      row: 1
      role: "The only path from the renderer to the main process. It exposes one API object grouped by area, and the renderer has no Node access of its own."
    - id: mcp
      label: "MCP servers"
      sub: "agent tools"
      col: 2
      row: 0
      shape: box
      role: "Let coding agents use the whiteboard, the mock server and the kanban boards through 78 tools over HTTP on localhost. Board and whiteboard changes are pushed to the open panel, and mock changes reload the running server."
    - id: main
      label: "Main process"
      sub: "IPC handlers"
      col: 2
      row: 1
      role: "Does everything that needs Node: terminals, databases, Docker, SSH, HTTP requests and the browser views."
    - id: native
      label: "Native"
      sub: "native modules"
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
  - title: "Electron's two processes"
    body: "The app has two halves: a Node main process that runs terminals, databases and SSH, and a React renderer that draws the panels. Electron fits because it handles both real terminals, through node-pty, and embedded web pages in the same window."
    touches: ["main", "native", "preload"]
  - title: "A direct path for terminal output"
    body: "The stores only track which terminals exist and their status. Output goes from the PTY over IPC straight into xterm.js, because a busy terminal produces thousands of chunks a second, and a queue that runs commands one at a time would hold everything else up."
    touches: ["stores", "preload", "main", "xterm"]
  - title: "Native views over browser panels"
    body: "Embedded pages are native views owned by the main process, not part of the app's page. The renderer measures each browser panel whenever its size changes and sends the bounds over, and the main process places the view on top. This keeps sites apart from the app without the webview tag's security problems."
    touches: ["panels", "main", "native"]
  - title: "One layout tree for all panels"
    body: "Every open panel is a pane in the layout tree, and closing one destroys it. Nothing stays mounted in the background, so tabs, splits and panel state can't drift out of step with what's on screen. Shell sessions and web pages are cheap to recreate when you open them again."
    touches: ["panels", "stores"]
---
