---
title: "ssh-chat"
summary: "A chat server you join with plain ssh. Your SSH key is your account."
kind: "Server"
order: 6
stack: ["Go", "Bubble Tea", "Wish"]
links:
  source: https://github.com/NaiKiDEV/ssh-chat
shots:
  - src: /shots/ssh-chat-1.webp
    width: 1920
    height: 1200
    alt: "A terminal chat room with messages from several users and a list of who is online."
  - src: /shots/ssh-chat-2.webp
    width: 1280
    height: 1097
    alt: "The ssh-chat lobby with a list of rooms."
intro: "No client to install and no sign-up. You connect with the ssh you already have, and your key fingerprint keeps your name and settings between visits."
facts: ["no passwords", "limits per user, IP, session and message", "written in Go"]
diagram:
  nodes:
    - { id: ssh, label: "ssh client", sub: "any terminal", col: 0, row: 0, shape: external }
    - { id: server, label: "Server", sub: "middleware, limits", col: 1, row: 0 }
    - { id: hub, label: "Hub", sub: "rooms and names", col: 1, row: 1, shape: core }
    - { id: ui, label: "Session", sub: "Bubble Tea, one per user", col: 2, row: 0 }
    - { id: profiles, label: "Profiles", sub: "JSON on disk", col: 2, row: 1, shape: store }
  edges:
    - { from: ssh, to: server, label: "public key" }
    - { from: server, to: ui }
    - { from: ui, to: hub, label: "send" }
    - { from: hub, to: ui, label: "notify", kind: event }
    - { from: hub, to: profiles }
decisions:
  - title: "Your key is your account"
    body: "Your profile comes back next time you connect with the same key, and nobody else can take your saved name. Anyone can still join as a guest. Lose the key and you lose the name."
    touches: ["ssh", "server", "hub", "profiles"]
  - title: "The hub never waits for a slow terminal"
    body: "Each session has a one-slot notification channel. The hub signals without blocking and the session pulls a fresh snapshot when it's ready, so a burst of messages becomes one redraw."
    touches: ["hub", "ui"]
  - title: "Limits at every layer"
    body: "Rate limits per user and IP, connection caps, a maximum terminal size, and messages stripped of control codes and look-alike characters before anyone sees them."
    touches: ["server", "ui"]
  - title: "Only profiles are saved"
    body: "Messages live in memory and rooms vanish when the last person leaves. Profiles are written atomically with a version check, so an older write can't replace a newer one."
    touches: ["hub", "profiles"]
---
