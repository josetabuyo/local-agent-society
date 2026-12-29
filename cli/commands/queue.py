import time

import click
from cli import api


@click.group()
def queue():
    """Manage the TTS speech queue."""


@queue.command("ls")
@click.option("--minutes", type=int, default=15, show_default=True, help="How far back to show what was already said.")
def queue_ls(minutes):
    """What every agent said in the last minutes, then what is waiting: read it before adding to it."""
    data = api.get("/queue")
    try:
        after = int((time.time() - minutes * 60) * 1000)
        talk = api.get(f"/conversation?after={after}&limit=1000").get("messages", [])
    except (Exception, SystemExit):
        talk = []   # an older backend: what is waiting is all it can tell
    said = [m for m in talk if m.get("kind") == "speak"][-15:]
    if said:
        click.echo(f"Said in the last {minutes} min:")
        for m in said:
            text = " ".join(str(m.get("text", "")).split())
            click.echo(f"  {time.strftime('%H:%M', time.localtime(m['ts'] / 1000))} [{m.get('agent', '?')}] {text[:140]}{'…' if len(text) > 140 else ''}")
        click.echo("Waiting:")
    if not data:
        click.echo("Queue is empty.")
        return
    for i, item in enumerate(data, 1):
        click.echo(f"{i}. [{item.get('name','?')}] {item.get('text','')}")


@queue.command("clear")
def queue_clear():
    """Clear all pending TTS messages."""
    api.delete("/queue")
    click.echo("Queue cleared.")


@queue.command("summarize")
@click.option("--after", type=int, default=None,
              help="Queued clips of one agent that trigger a summary (0 = off, min 2).")
@click.option("--wait", "wait_s", type=int, default=None,
              help="Seconds the oldest of them must have waited.")
def queue_summarize(after, wait_s):
    """Show or set the backlog digest: once an agent has AFTER clips waiting
    WAIT seconds, they are dropped and the agent is asked for one summary."""
    body = {k: v for k, v in {"summarize_after": after, "summarize_wait_s": wait_s}.items() if v is not None}
    s = api.put("/queue/settings", body) if body else api.get("/queue/settings")
    if s["summarize_after"] == 0:
        click.echo("Backlog digest: off (every queued clip plays).")
    else:
        click.echo(f"Backlog digest: {s['summarize_after']}+ clips of one agent waiting {s['summarize_wait_s']}s "
                   "→ replaced by one summary from that agent.")
