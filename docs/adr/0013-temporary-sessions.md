# ADR 0013 — Somebody is behind every open widget: the temporary session, and LAS's terminals

- Status: accepted, 2026-12-31 (José)
- Builds on: ADR 0006 (detached sessions), ADR 0008 (voice sessions), ADR 0010 (one surface)

## Context

An agent's page opens with one gesture, but talking to it worked only if a terminal had been opened first: with no
session, a message waited in the mailbox and nobody answered.

## Decision

- **Temporary session.** Opening an agent's widget while the agent has no session opens one with no terminal
  (`POST /agents/{name}/temp-session`). So does the human talking or typing to it from this computer's pages; the
  message waits in the mailbox until the session connects. A message from an agent, the phone or another computer
  does not. Widgets restored at launch do not either: the first message does.
- **It leaves by itself** (`DELETE …/temp-session`) when the widget closes or a real terminal of the agent connects.
  Never in the middle of a turn: a session whose bridge has a child process is busy, and is asked again every 20 s.
  If the widget comes back meanwhile, it stays. Only the session recorded in `data/temp_sessions.json` is ever closed.
- **It remembers.** The next temporary session of the agent goes on with the last one's conversation
  (`data/temp_conversations.json`, per runtime). A new one starts only when the human says "nueva conversación".
- **LAS's terminals** (`cli/terminals.py`, `terminals` in `~/.las/settings.json`, `GET/POST /terminals`): the runtimes
  there are (Claude, Claude relay, Codex, and any added command, run as `las <command…>`), each on or off, the usual one
  (Claude; `none` = nothing opens by itself) and what a double click on the dock's button does. An agent may choose its
  own: `terminal` and `terminal_double` in its `.las-agent.json`.
- **The dock's button**: one press opens the Terminals panel and another goes back; two presses do the usual thing, a
  terminal in the agent's folder and nothing else unless changed. Nothing is behind a long press any more.
- **A tile is the agent.** Carried off any page and let go, its widget is there. Back on its own spot, or Esc: nothing.

## Consequences

- An idle temporary session costs one bridge process and no tokens; a model runs only when a message arrives.
- `/terminals` stores commands this computer runs: only its own pages and loopback may change it; no `/device` alias.
- `LAS_NO_TEMP_SESSIONS=1` in the backend's environment stops messages from opening one (the tests use it).
