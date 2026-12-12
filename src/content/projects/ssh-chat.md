---
title: "ssh-chat"
summary: "A chat server you join with plain ssh, where your SSH key is your account."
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
intro: "You ssh in, pick a room in the lobby or type a new one, and chat, with no client to install and no sign-up. Your key keeps your name, color and time zone between visits."
facts: ["no passwords", "about 3,200 lines of Go"]
diagram:
  nodes:
    - id: ssh
      label: "ssh client"
      sub: "any terminal"
      col: 0
      row: 0
      shape: external
      role: "Plain OpenSSH with nothing to install. If it offers a public key, that key is the login, and without one you join as a guest."
    - id: server
      label: "SSH server"
      sub: "Wish"
      col: 1
      row: 0
      role: "Checks every connection before chat starts: connection rate and count per IP, terminal size and idle time. Then it turns the key into a fingerprint and loads that profile."
    - id: ui
      label: "Session"
      sub: "Bubble Tea"
      col: 2
      row: 0
      role: "One Bubble Tea program per connection draws the lobby, the room and the settings screen. It waits for a nudge from the hub and redraws from a fresh copy of the room."
    - id: profiles
      label: "Profiles"
      sub: "one JSON file"
      col: 1
      row: 1
      shape: store
      role: "Name, color and time zone for each key fingerprint, kept in one JSON file. The hub asks it who owns a name before anyone can take it."
    - id: hub
      label: "Hub"
      sub: "chat rooms"
      col: 2
      row: 1
      shape: core
      role: "Holds every room, its recent messages and who holds which name, behind one lock. Sending, joining and renaming all go through it, and afterwards it nudges everyone in the room."
  edges:
    - { from: ssh, to: server, label: "public key" }
    - { from: server, to: ui }
    - { from: ui, to: hub, label: "send" }
    - { from: hub, to: ui, label: "nudge", kind: event }
    - { from: server, to: profiles, label: "load, save" }
    - { from: hub, to: profiles, label: "name owner" }
decisions:
  - title: "Keys as accounts"
    body: "The server accepts any public key and uses its SHA-256 fingerprint as your account, so your name, color and time zone come back next time and nobody else can take that name. Without a key you join as a guest until you disconnect."
    touches: ["ssh", "server", "profiles", "hub"]
  - title: "One-slot wake-up channels"
    body: "All rooms sit behind one lock, so the hub can't wait on anyone's connection while holding it. Each session has a channel with room for one signal, and the hub drops a signal into each member's channel and skips the full ones. A slow terminal redraws once after a burst instead of falling behind."
    touches: ["hub", "ui"]
  - title: "Limits per IP and connection"
    body: "Anyone with ssh can connect, so everything has a cap: connections per IP, users and rooms per server, and message rate and size per connection. Messages lose escape sequences, and names are plain ASCII so nobody can fake one with look-alike letters."
    touches: ["ssh", "server", "ui", "hub"]
  - title: "Messages in memory, profiles on disk"
    body: "Messages live in memory, the last 200 per room, and rooms typed into the lobby disappear when the last person leaves. Profiles are the only thing on disk, in one JSON file written to a temp file and renamed over the old one, so a crash never leaves half a file."
    touches: ["hub", "profiles"]
---
