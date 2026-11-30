"""`las pair` — join two machines of the society with one line pasted over chat.

    las pair                 # prints (and copies) this machine's code
    las pair vxfriend:...    # pairs with the machine that sent you that code

A code is `vxfriend:<envName>:<pubkeyHex>`: the machine's name in the society
and its Nostr public key. Only public data, so it can travel by WhatsApp.
Each side pastes the other's code once. Trust, transport and the friends store
are vortexia's (docs/adr/0001-device-pairing.md); this command only reads the
machine's identity from vortexia.env and calls `vortexia friends add`.
"""
from __future__ import annotations

import os
import re
import subprocess
import sys
from pathlib import Path

import click

REPO = Path(__file__).resolve().parent.parent.parent
CODE_RE = re.compile(r"^vxfriend:([a-z0-9][a-z0-9._-]{0,62}):([0-9a-f]{64})$")


def vortexia_dir() -> Path:
    return Path(os.environ.get("VORTEXIA_ROOT") or REPO.parent / "vortexia")


def _env_file() -> dict:
    values = {}
    try:
        for line in (vortexia_dir() / "vortexia.env").read_text(encoding="utf-8").splitlines():
            key, sep, value = line.strip().partition("=")
            if sep and not key.startswith("#"):
                values[key] = value.strip()
    except OSError:
        pass
    return values


def public_key(secret_hex: str) -> str:
    script = ("import {getPublicKey} from 'nostr-tools/pure';"
              "console.log(getPublicKey(Uint8Array.from(Buffer.from(process.env.SK,'hex'))))")
    out = subprocess.run(["node", "--input-type=module", "-e", script], cwd=vortexia_dir(),
                         env={**os.environ, "SK": secret_hex}, capture_output=True, text=True)
    return out.stdout.strip()


def my_code() -> str | None:
    env = _env_file()
    name, secret = env.get("VORTEXIA_ENV_NAME"), env.get("VORTEXIA_NOSTR_SECRET_KEY")
    if not name or not secret:
        return None
    pk = public_key(secret)
    return f"vxfriend:{name}:{pk}" if pk else None


def include_in_relay(name: str) -> bool:
    """Add `name` to VORTEXIA_RELAY_ENV_NAMES; True if vortexia.env changed.

    Until vortexia derives the relayed environments from its friends store,
    a friend missing from that list is paired but never relayed (bridge.js)."""
    path = vortexia_dir() / "vortexia.env"
    try:
        lines = path.read_text(encoding="utf-8").splitlines()
    except OSError:
        return False
    for i, line in enumerate(lines):
        key, sep, value = line.partition("=")
        if key.strip() == "VORTEXIA_RELAY_ENV_NAMES" and sep:
            names = [n.strip() for n in value.split(",") if n.strip()]
            if name in names:
                return False
            lines[i] = "VORTEXIA_RELAY_ENV_NAMES=" + ",".join([*names, name])
            break
    else:
        lines.append(f"VORTEXIA_RELAY_ENV_NAMES={_env_file().get('VORTEXIA_ENV_NAME', '')},{name}".replace("=,", "="))
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return True


def restart_vortexia() -> None:
    """vortexia reads vortexia.env at start only."""
    if sys.platform == "win32":
        from cli import winservice
        winservice.stop()
        winservice.start()
    elif sys.platform == "darwin":
        subprocess.run(["launchctl", "kickstart", "-k", f"gui/{os.getuid()}/com.localagentsociety.vortexia"],
                       capture_output=True)


def parse_code(text: str) -> tuple[str, str] | None:
    """The name and key in a pasted code, forgiving the spaces and quotes chats add."""
    m = CODE_RE.match(text.strip().strip("\"'`").strip().lower().replace(" ", ""))
    return (m.group(1), m.group(2)) if m else None


def copy_to_clipboard(text: str) -> bool:
    cmd = ["clip"] if sys.platform == "win32" else ["pbcopy"] if sys.platform == "darwin" else None
    if not cmd:
        return False
    try:
        subprocess.run(cmd, input=text.encode("utf-16le" if sys.platform == "win32" else "utf-8"), check=True)
        return True
    except (OSError, subprocess.CalledProcessError):
        return False


def _show_mine(code: str) -> None:
    copied = copy_to_clipboard(code)
    click.echo("This machine's code" + (" (copied — paste it in the chat):" if copied else ":"))
    click.echo(f"\n  {code}\n")


@click.command("pair")
@click.argument("code", required=False)
def pair(code):
    """Pair this machine with a friend's: share your code, paste theirs.

    \b
      las pair                 # your code, copied to the clipboard: send it by chat
      las pair vxfriend:...    # paste the code your friend sent you
    """
    mine = my_code()
    if not mine:
        click.echo("This machine has no society identity yet (vortexia.env). "
                   "On Windows run install.ps1 again; on a Mac see vortexia/vortexia.env.example.", err=True)
        raise SystemExit(1)
    if not code:
        _show_mine(mine)
        click.echo("When your friend sends theirs: las pair <their code>")
        return
    parsed = parse_code(code)
    if not parsed:
        click.echo("That is not a pairing code — it looks like vxfriend:<name>:<64 hex characters>.", err=True)
        raise SystemExit(1)
    name, key = parsed
    if f"vxfriend:{name}:{key}" == mine:
        click.echo("That is this machine's own code — paste your friend's.", err=True)
        raise SystemExit(1)
    out = subprocess.run(["node", "src/index.js", "friends", "add", name, key, "--label", name],
                         cwd=vortexia_dir(), capture_output=True, text=True)
    if out.returncode != 0:
        click.echo((out.stderr or out.stdout).strip() or "vortexia friends add failed", err=True)
        raise SystemExit(1)
    if include_in_relay(name):
        click.echo("Restarting vortexia so it relays to them...")
        restart_vortexia()
    click.echo(f"Paired with {name}. Their agents answer as Name@{name}.")
    click.echo("If they don't have your code yet:")
    _show_mine(mine)
