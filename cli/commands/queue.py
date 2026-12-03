import click
from cli import api


@click.group()
def queue():
    """Manage the TTS speech queue."""


@queue.command("ls")
def queue_ls():
    """Show pending items in the TTS queue."""
    data = api.get("/queue")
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
