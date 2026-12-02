"""`las mute` / `las unmute` — every agent on this machine silent, or speaking again.

One agent at a time is `las agent mute NAME`; this is the machine-wide switch
(also the tray's "Mute all agents" and the map's 🔇 button)."""
from __future__ import annotations

import click

from cli import api


@click.command("mute")
@click.option("--status", "show", is_flag=True, help="Only say whether everything is muted.")
def mute_cmd(show):
    """Silence every agent on this machine (and stop what is speaking now)."""
    if show:
        click.echo("all agents muted" if api.get("/mute-all").get("on") else "agents speak")
        return
    api.post("/mute-all", {})
    click.echo("All agents muted. `las unmute` brings their voices back.")


@click.command("unmute")
def unmute_cmd():
    """Let every agent on this machine speak again (per-agent mutes stay)."""
    api.delete("/mute-all")
    click.echo("Agents speak again.")
