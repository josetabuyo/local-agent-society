"""`las nearby` — machines in the same room, which go quiet together.

    las nearby                # list them (and which one has its mic open now)
    las nearby add uy-mac     # when the mic opens here, uy-mac stops speaking too
    las nearby remove uy-mac

Run it on both machines: each one decides whom it silences. A friend machine in
another city is NOT nearby — it keeps talking while you dictate. See
backend/neighbors.py.
"""
from __future__ import annotations

import click

from cli import api


@click.group("nearby", invoke_without_command=True)
@click.pass_context
def nearby(ctx):
    """Machines in the same room: when the mic opens on one, all go quiet."""
    if ctx.invoked_subcommand:
        return
    data = api.get("/nearby")
    envs, holding = data.get("neighbors", []), set(data.get("holding_now", []))
    if not envs:
        click.echo("No nearby machines. Add one with: las nearby add <machine>")
        return
    for env in envs:
        click.echo(f"  {env}{'   🎙 mic open — voices here wait' if env in holding else ''}")


@nearby.command("add")
@click.argument("env")
def add(env):
    """Silence ENV's agents whenever the mic opens here."""
    api.post(f"/nearby/{env.strip().lower()}", {})
    click.echo(f"{env}: nearby. Run `las nearby add <this machine>` there too, so it works both ways.")


@nearby.command("remove")
@click.argument("env")
def remove(env):
    """Stop silencing ENV."""
    api.delete(f"/nearby/{env.strip().lower()}")
    click.echo(f"{env}: no longer nearby.")
