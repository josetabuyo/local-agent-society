"""
Tests for the top-level CLI command groups (system/status, ports, voices,
queue) using click.testing.CliRunner.

`cli.api`'s get/post/delete/patch are monkeypatched to canned in-memory
responses -- no live backend is ever contacted. Each command group gets:

  - a happy-path test asserting the expected output is rendered from a
    canned response,
  - a backend-down test where the relevant cli.api function is monkeypatched
    to raise SystemExit(1) (mirroring cli.api._request's real behavior on a
    connection failure), asserting a clean non-zero exit with the error
    still visible in output,
  - (ports only) a malformed-response test for `las ports free` covering the
    guard in cli/commands/ports.py for responses missing the 'port' key.
"""
from click.testing import CliRunner

from cli.commands import system as system_mod
from cli.commands import ports as ports_mod
from cli.commands import voices as voices_mod
from cli.commands import queue as queue_mod


def _backend_down(*_a, **_kw):
    """Mimic cli.api._request's real behavior when the backend is unreachable."""
    print("Error: backend not running. Try `las start`.")
    raise SystemExit(1)


# ---------------------------------------------------------------------------
# las status
# ---------------------------------------------------------------------------

def test_status_happy_path(monkeypatch):
    responses = {
        "/health": {"status": "ok"},
        "/agents": {"agentA": {"voice": "Samantha", "path": "/tmp/agentA"}},
        "/ports": {"8700": {"local_agent": "backend"}},
    }
    monkeypatch.setattr(system_mod.api, "get", lambda path: responses[path])

    runner = CliRunner()
    result = runner.invoke(system_mod.status)

    assert result.exit_code == 0
    assert "Backend  : ok" in result.output
    assert "agentA" in result.output
    assert ":8700" in result.output
    assert "backend" in result.output


def test_status_backend_down(monkeypatch):
    monkeypatch.setattr(system_mod.api, "get", _backend_down)

    runner = CliRunner()
    result = runner.invoke(system_mod.status)

    assert result.exit_code != 0
    assert "backend not running" in result.output


# ---------------------------------------------------------------------------
# las ports ls
# ---------------------------------------------------------------------------

def test_ports_ls_happy_path(monkeypatch):
    data = {"8700": {"local_agent": "backend", "app": "api"}}
    monkeypatch.setattr(ports_mod.api, "get", lambda path: data)

    runner = CliRunner()
    result = runner.invoke(ports_mod.ports, ["ls"])

    assert result.exit_code == 0
    assert ":8700" in result.output
    assert "backend" in result.output
    assert "api" in result.output


def test_ports_ls_backend_down(monkeypatch):
    monkeypatch.setattr(ports_mod.api, "get", _backend_down)

    runner = CliRunner()
    result = runner.invoke(ports_mod.ports, ["ls"])

    assert result.exit_code != 0
    assert "backend not running" in result.output


# ---------------------------------------------------------------------------
# las ports free — malformed-response tolerance
# ---------------------------------------------------------------------------

def test_ports_free_malformed_response_missing_port_key(monkeypatch):
    """Backend returns a dict without 'port' -- must exit cleanly with an
    error, never print the literal string 'None' or raise KeyError."""
    monkeypatch.setattr(ports_mod.api, "get", lambda path: {"unexpected": "shape"})

    runner = CliRunner()
    result = runner.invoke(ports_mod.ports, ["free"])

    assert result.exit_code != 0
    assert result.exception is None or isinstance(result.exception, SystemExit)
    assert "None" not in result.output.split("\n")
    assert "Error" in result.output


def test_ports_free_happy_path(monkeypatch):
    monkeypatch.setattr(ports_mod.api, "get", lambda path: {"port": 9001})

    runner = CliRunner()
    result = runner.invoke(ports_mod.ports, ["free"])

    assert result.exit_code == 0
    assert result.output.strip() == "9001"


# ---------------------------------------------------------------------------
# las voices list
# ---------------------------------------------------------------------------

def test_voices_list_happy_path(monkeypatch):
    data = {"voices": [
        {"name": "em_alex+am_onyx", "lang": "es-ES", "gender": "male", "pin_only": True,
         "agents": [{"agent": "LocalAgentSociety", "how": "pinned", "inactive": False}]},
        {"name": "ef_dora", "lang": "es-ES", "gender": "female", "pin_only": False, "agents": []},
        {"name": "af_heart", "lang": "en-US", "gender": "female", "pin_only": False,
         "agents": [{"agent": "Old", "how": "hashed", "inactive": True}]},
    ]}
    monkeypatch.setattr(voices_mod.api, "get", lambda path: data)

    runner = CliRunner()
    result = runner.invoke(voices_mod.voices, ["list"])
    assert result.exit_code == 0
    assert "Spanish" in result.output and "English" in result.output
    assert "♂ em_alex+am_onyx" in result.output and "LocalAgentSociety" in result.output
    assert "Old (hash) · inactive" in result.output

    free = CliRunner().invoke(voices_mod.voices, ["list", "--free"]).output
    assert "ef_dora" in free and "em_alex+am_onyx" not in free and "af_heart" not in free
    male = CliRunner().invoke(voices_mod.voices, ["list", "--lang", "es", "--gender", "male"]).output
    assert "em_alex+am_onyx" in male and "ef_dora" not in male


def test_voices_list_backend_down(monkeypatch):
    monkeypatch.setattr(voices_mod.api, "get", _backend_down)

    runner = CliRunner()
    result = runner.invoke(voices_mod.voices, ["list"])

    assert result.exit_code != 0
    assert "backend not running" in result.output


# ---------------------------------------------------------------------------
# las queue ls
# ---------------------------------------------------------------------------

def test_queue_ls_happy_path(monkeypatch):
    data = [{"name": "AgentA", "text": "hello"}]
    monkeypatch.setattr(queue_mod.api, "get", lambda path: data)

    runner = CliRunner()
    result = runner.invoke(queue_mod.queue, ["ls"])

    assert result.exit_code == 0
    assert "AgentA" in result.output
    assert "hello" in result.output


def test_queue_ls_empty(monkeypatch):
    monkeypatch.setattr(queue_mod.api, "get", lambda path: [])

    runner = CliRunner()
    result = runner.invoke(queue_mod.queue, ["ls"])

    assert result.exit_code == 0
    assert "Queue is empty." in result.output


def test_queue_ls_backend_down(monkeypatch):
    monkeypatch.setattr(queue_mod.api, "get", _backend_down)

    runner = CliRunner()
    result = runner.invoke(queue_mod.queue, ["ls"])

    assert result.exit_code != 0
    assert "backend not running" in result.output


def test_las_version_prints_the_release_and_commit():
    """`las --version` (asked for from another machine) prints pyproject's version and the short commit."""
    from click.testing import CliRunner
    from cli.main import cli
    from cli import updater
    for flag in ("--version", "-V"):
        result = CliRunner().invoke(cli, [flag])
        assert result.exit_code == 0, result.output
        assert result.output.strip() == f"las v{updater.version()} ({updater.head()[:7]})"


def test_las_mute_and_unmute_flip_the_machine_wide_switch(monkeypatch):
    from click.testing import CliRunner
    from cli.main import cli
    import cli.commands.mute as m
    calls = []
    monkeypatch.setattr(m.api, "post", lambda path, data=None, timeout=None: calls.append(("post", path)) or {"on": True})
    monkeypatch.setattr(m.api, "delete", lambda path: calls.append(("delete", path)) or {"on": False})
    monkeypatch.setattr(m.api, "get", lambda path, timeout=None: {"on": True})
    r = CliRunner()
    assert r.invoke(cli, ["mute"]).exit_code == 0
    assert r.invoke(cli, ["unmute"]).exit_code == 0
    assert "muted" in r.invoke(cli, ["mute", "--status"]).output
    assert calls == [("post", "/mute-all"), ("delete", "/mute-all")]


def test_queue_ls_shows_what_was_said_before_what_waits(monkeypatch):
    import time
    now = int(time.time() * 1000)
    talk = {"messages": [{"kind": "speak", "agent": "Beta", "text": "The GPU is free.", "ts": now},
                         {"kind": "message", "agent": "Beta", "text": "between agents", "ts": now}]}
    monkeypatch.setattr(queue_mod.api, "get", lambda path: [{"name": "AgentA", "text": "hello"}] if path == "/queue" else talk)
    out = CliRunner().invoke(queue_mod.queue, ["ls"]).output
    assert out.index("[Beta] The GPU is free.") < out.index("Waiting:") < out.index("[AgentA] hello")
    assert "between agents" not in out
