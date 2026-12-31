"""Which runtimes LAS may put behind an agent, and which one goes there by itself (docs/adr/0013).

One place for the whole machine, `terminals` in ~/.las/settings.json:

    {"default": "codex", "double": "terminal", "off": ["claudeRelay"], "added": [{"id": "gemma", "command": "ollama run gemma"}]}

An agent may choose its own `terminal` / `terminal_double` in its .las-agent.json; without them it follows LAS.
"""
from __future__ import annotations

import re
import shlex
from pathlib import Path

from cli import society

BUILTIN = {"claude": "Claude", "claudeRelay": "Claude (relay)", "codex": "Codex"}
NONE = "none"                       # nothing opens by itself
# What a double click on the dock's terminal button does. "terminal": a terminal in the agent's folder, nothing else.
ACTIONS = ("terminal", "continue", "claude", "codex", "folder")
AGENT_KEYS = ("terminal", "terminal_double")


def _raw(settings_file: Path | None = None) -> dict:
    raw = society.read_settings(settings_file).get("terminals")
    return raw if isinstance(raw, dict) else {}


def runtimes(settings_file: Path | None = None) -> list[dict]:
    """Every runtime LAS knows: the built-in ones, then the added ones; `on` = it may be used."""
    raw = _raw(settings_file)
    # The second Claude account is off until it exists (`las claudeRelay` creates it).
    off = raw["off"] if isinstance(raw.get("off"), list) else ([] if (Path.home() / ".claude-relay").is_dir() else ["claudeRelay"])
    out = [{"id": i, "label": label, "command": f"las {i} --headless", "added": False, "on": i not in off} for i, label in BUILTIN.items()]
    for a in raw.get("added") if isinstance(raw.get("added"), list) else []:
        if isinstance(a, dict) and isinstance(a.get("id"), str) and isinstance(a.get("command"), str):
            out.append({"id": a["id"], "label": a["id"], "command": a["command"], "added": True, "on": a["id"] not in off})
    return out


def view(config: dict | None = None, settings_file: Path | None = None) -> dict:
    """LAS's choices, the agent's own (None = it follows LAS) and what applies to it in the end."""
    raw, known, config = _raw(settings_file), runtimes(settings_file), config or {}
    on = [r["id"] for r in known if r["on"]]
    usable = lambda i: i == NONE or i in on
    default = raw.get("default", "claude")
    if not usable(default):         # it was turned off: the first one left
        default = on[0] if on else NONE
    double = raw.get("double") if raw.get("double") in ACTIONS else ACTIONS[0]
    own = {"default": config.get("terminal"), "double": config.get("terminal_double")}
    return {"runtimes": known, "actions": list(ACTIONS), "default": default, "double": double, "own": own,
            "effective": {"default": own["default"] if own["default"] and usable(own["default"]) else default,
                          "double": own["double"] if own["double"] in ACTIONS else double}}


def change(patch: dict, settings_file: Path | None = None, reserved: tuple | set = ()) -> dict:
    """One change to LAS's choices: {default} {double} {on: id} {off: id} {add: command line} {remove: id}.
    `reserved`: words that can't start an added command (las's own subcommands). ValueError says what is wrong."""
    f = settings_file or society.SETTINGS_FILE
    known = {r["id"]: r for r in runtimes(f)}
    raw, off = dict(_raw(f)), [i for i, r in known.items() if not r["on"]]
    added = [{"id": r["id"], "command": r["command"]} for r in known.values() if r["added"]]
    for key, value in patch.items():
        if key == "default":
            if value != NONE and not (value in known and known[value]["on"]):
                raise ValueError(f"{value!r} is not one of the terminals that are on")
            raw["default"] = value
        elif key == "double":
            if value not in ACTIONS:
                raise ValueError(f"double must be one of {', '.join(ACTIONS)}")
            raw["double"] = value
        elif key in ("on", "off"):
            if value not in known:
                raise ValueError(f"no terminal called {value!r}")
            off = [i for i in off if i != value] + ([value] if key == "off" else [])
        elif key == "add":
            try:
                argv = shlex.split(str(value))
            except ValueError as err:
                raise ValueError(f"that command does not read: {err}") from err
            word = Path(argv[0]).name if argv else ""
            if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,40}", word) or argv[0].startswith("-"):
                raise ValueError("write the command as you would in a terminal, starting with the program's name")
            if argv[0] in reserved:
                raise ValueError(f"{argv[0]!r} is a word of las itself")
            i, n = word, 2
            while i in known or i == NONE or any(a["id"] == i for a in added):
                i, n = f"{word}-{n}", n + 1
            added.append({"id": i, "command": shlex.join(argv)})
        elif key == "remove":
            if value not in known or not known[value]["added"]:
                raise ValueError(f"{value!r} is not one you added")
            added, off = [a for a in added if a["id"] != value], [i for i in off if i != value]
        else:
            raise ValueError(f"unknown change {key!r}")
    settings = society.read_settings(f)
    settings["terminals"] = {**raw, "off": off, "added": added}
    society._write_settings(settings, f)
    return view(None, f)
