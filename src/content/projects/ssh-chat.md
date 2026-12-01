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
intro: "No client to install and no sign-up. You ssh in, pick a room in the lobby or type a new one, and chat. Your key keeps your name, color and time zone between visits."
facts: ["no passwords", "limits per IP and per connection", "about 3,200 lines of Go"]
diagram:
  nodes:
    - id: ssh
      label: "ssh client"
      sub: "any terminal"
      col: 0
      row: 0
      shape: external
      role: "Plain OpenSSH, nothing to install. If it offers a public key, that key is the login. If it has none, the server lets it in as a guest."
    - id: server
      label: "SSH server"
      sub: "Wish middleware"
      col: 1
      row: 0
      role: "Checks every connection before any chat starts: how fast an IP opens connections, at most 10 open per address, a terminal no bigger than 500 by 300, and an idle timeout. Then it turns the key into a fingerprint and loads that profile."
    - id: ui
      label: "Session"
      sub: "Bubble Tea, one per connection"
      col: 2
      row: 0
      role: "One Bubble Tea program per connection draws the lobby, the room and the settings screen into that ssh channel. It waits on a one-slot channel and redraws from a fresh copy of the room."
    - id: profiles
      label: "Profiles"
      sub: "one JSON file"
      col: 1
      row: 1
      shape: store
      role: "Name, color and time zone for each key fingerprint, in .data/profiles.json, up to 10,000 of them. The hub asks it who owns a name before anyone can take it."
    - id: hub
      label: "Hub"
      sub: "rooms, names, history"
      col: 2
      row: 1
      shape: core
      role: "Every room, its last 200 messages and who holds which name, behind one lock. Sending, joining and renaming all go through it, and afterwards it nudges everyone in the room."
  edges:
    - { from: ssh, to: server, label: "public key" }
    - { from: server, to: ui }
    - { from: ui, to: hub, label: "send" }
    - { from: hub, to: ui, label: "nudge", kind: event }
    - { from: server, to: profiles, label: "load, save" }
    - { from: hub, to: profiles, label: "name owner" }
decisions:
  - title: "Your key is your account"
    body: "There are no passwords. The server accepts any public key and uses its SHA-256 fingerprint as your account, so your name, color and time zone come back next time and nobody else can take that name. Without a key you join as a guest, shown as ~name, until you disconnect. There's no recovery: a new key is a new person."
    touches: ["ssh", "server", "profiles", "hub"]
  - title: "The hub never waits for a terminal"
    body: "All rooms sit behind one lock, so the hub can't wait on anyone's connection while it holds it. Each session has a channel with room for one signal. The hub drops a signal into every member's channel, skips the full ones and moves on, so a burst of ten messages costs a slow terminal one redraw. The price is that every wake-up copies the room's whole history, up to 200 messages, under that lock."
    touches: ["hub", "ui"]
  - title: "A limit at every layer"
    body: "Anyone with ssh can connect, so everything has a cap. Per IP: a new connection every 2 seconds, at most 10 open. Per server: 200 users and 100 rooms. Per connection: 2 messages a second, 1,000 characters and 20 lines a message. Messages lose escape sequences, and names are plain ASCII so nobody can fake one with look-alike letters. An office behind one NAT shares those 10 connections."
    touches: ["ssh", "server", "ui", "hub"]
  - title: "Only profiles are saved"
    body: "Messages live in memory, the last 200 per room, and a restart wipes them. Rooms typed into the lobby disappear when the last person leaves. Profiles are the only thing on disk: one JSON file, written whole to a temp file, synced and renamed over the old one, so a crash never leaves half of each. Rewriting the whole file is fine because it's capped at 10,000 profiles."
    touches: ["hub", "profiles"]
---
