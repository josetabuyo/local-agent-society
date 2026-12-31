"""LAS's terminals (cli/terminals.py) and the temporary session behind a widget that was closed (docs/adr/0013)."""
import pytest

from cli import terminals
from tests.test_sessions import app, _register   # noqa: F401 — the same isolated backend


def test_claude_is_the_usual_one_and_a_double_click_only_opens_the_folders_terminal():
    v = terminals.view({})
    assert v["effective"] == {"default": "claude", "double": "terminal"}
    assert {r["id"] for r in v["runtimes"]} == {"claude", "claudeRelay", "codex"}


def test_an_agent_chooses_its_own_and_follows_las_otherwise():
    terminals.change({"default": "codex", "double": "continue"})
    assert terminals.view({})["effective"] == {"default": "codex", "double": "continue"}
    assert terminals.view({"terminal": "claude", "terminal_double": "folder"})["effective"] == {"default": "claude", "double": "folder"}
    assert terminals.view({"terminal": "none"})["effective"]["default"] == "none"


def test_one_turned_off_is_never_the_one_that_opens():
    terminals.change({"off": "claude"})
    v = terminals.view({"terminal": "claude"})
    assert v["default"] != "claude" and v["effective"]["default"] == v["default"]
    with pytest.raises(ValueError):
        terminals.change({"default": "claude"})
    terminals.change({"on": "claude"})
    assert terminals.view({})["default"] == "claude"


def test_a_program_is_added_and_taken_away():
    v = terminals.change({"add": "ollama run gemma3"}, reserved={"speak"})
    assert next(r for r in v["runtimes"] if r["added"]) == {"id": "ollama", "label": "ollama", "command": "ollama run gemma3", "added": True, "on": True}
    v = terminals.change({"add": "ollama run 'a; b'"})
    assert [r["id"] for r in v["runtimes"] if r["added"]] == ["ollama", "ollama-2"]
    terminals.change({"default": "ollama"})
    v = terminals.change({"remove": "ollama"})
    assert v["default"] == "claude" and [r["id"] for r in v["runtimes"] if r["added"]] == ["ollama-2"]
    for bad in ("", "speak hola", "'", "--x", "$(id)"):
        with pytest.raises(ValueError):
            terminals.change({"add": bad}, reserved={"speak"})


@pytest.fixture
def behind(app, tmp_path, monkeypatch):
    main, client = app
    monkeypatch.setattr(main, "TEMP_SESSIONS_FILE", tmp_path / "temp.json")
    monkeypatch.setattr(main, "TEMP_TALKS_FILE", tmp_path / "talks.json")
    lines, closed, timers = [], [], []

    def run_las(line, cwd):
        lines.append(line)
        client.post("/agents/Robo/sessions", json={"sid": "temp-1", "runtime": "claude", "pid": 7, "cwd": "/x", "detached": {"command": "c", "log": "l"}})
        return "connected"
    monkeypatch.setattr(main, "_run_las", run_las)
    monkeypatch.setattr(main, "_has_children", lambda pid: main.busy)
    monkeypatch.setattr(main.os, "kill", lambda pid, sig: closed.append(pid))

    class Timer:
        def __init__(self, s, fn, args=(), kwargs=None):
            self.go = lambda: fn(*args, **(kwargs or {}))
        def start(self):
            timers.append(self.go)
    monkeypatch.setattr(main.threading, "Timer", Timer)
    main.busy = False
    return main, client, lines, closed, timers


def test_opening_a_widget_with_nobody_behind_opens_a_temporary_session_once(behind):
    main, client, lines, closed, _ = behind
    assert client.post("/agents/Robo/temp-session").json()["opened"] == "temp-1"
    assert lines == ["las claude --headless --no-widget"]
    assert client.post("/agents/Robo/temp-session").json()["opened"] is None and len(lines) == 1
    assert client.get("/terminals?agent=Robo").json()["temp"] == "temp-1"
    assert client.delete("/agents/Robo/temp-session").json()["state"] == "closed" and closed == [7]
    assert client.get("/agents/Robo/sessions").json()["sessions"] == []


def test_nothing_opens_beside_a_real_terminal_nor_when_none_is_wanted(behind, tmp_path):
    main, client, lines, closed, _ = behind
    terminals.change({"default": "none"})
    assert client.post("/agents/Robo/temp-session").json()["opened"] is None
    terminals.change({"default": "claude"})
    _register(client, "claude-1", "claude")
    assert client.post("/agents/Robo/temp-session").json()["opened"] is None
    assert client.delete("/agents/Robo/temp-session").json()["state"] == "none", "a real one is never closed"
    assert lines == [] and closed == []


def test_it_never_leaves_in_the_middle_of_a_turn_and_stays_if_the_widget_comes_back(behind):
    main, client, _, closed, timers = behind
    client.post("/agents/Robo/temp-session")
    main.busy = True
    assert client.delete("/agents/Robo/temp-session").json()["state"] == "busy" and closed == []
    client.post("/agents/Robo/temp-session")   # opened again
    main.busy = False
    timers.pop()()
    assert closed == [], "it stays"
    main.busy = True
    client.delete("/agents/Robo/temp-session")
    main.busy = False
    timers.pop()()
    assert closed == [7]


def test_a_failure_is_kept_for_the_panel(behind, monkeypatch):
    main, client, *_ = behind

    def fails(line, cwd):
        raise main.HTTPException(500, "claude not found on PATH")
    monkeypatch.setattr(main, "_run_las", fails)
    assert client.post("/agents/Robo/temp-session").status_code == 500
    assert "not found" in client.get("/terminals?agent=Robo").json()["error"]


def test_the_human_talking_from_a_page_calls_somebody_an_agent_or_the_phone_do_not(behind, monkeypatch):
    main, client, *_ = behind
    called = []
    monkeypatch.setattr(main, "_ensure_temp_later", called.append)
    client.post("/agents/send", json={"to": "Robo", "message": "hola", "source": "human"})
    assert called == ["Robo"]
    client.post("/agents/send", json={"to": "Robo", "message": "hola", "source": "agent", "from_agent": "X"})
    assert called == ["Robo"]


def test_only_this_computers_pages_change_the_terminals(app):
    _, client = app
    assert client.post("/terminals", json={"add": "echo hi"}, headers={"origin": "https://evil.example"}).status_code == 403
    assert client.post("/terminals", json={"add": "speak hi"}).status_code == 422
    assert client.post("/terminals", json={"add": "echo hi"}).json()["runtimes"][-1]["command"] == "echo hi"


def test_an_agents_own_choice_is_checked(app, tmp_path):
    _, client = app
    (tmp_path / ".las-agent.json").write_text('{"name": "Robo"}')
    assert client.patch("/agents/Robo/config", json={"terminal": "nope"}).status_code == 422
    assert client.patch("/agents/Robo/config", json={"terminal": "codex", "terminal_double": "folder"}).status_code == 200
    assert client.get("/terminals?agent=Robo").json()["effective"] == {"default": "codex", "double": "folder"}
    assert client.patch("/agents/Robo/config", json={"terminal": None}).status_code == 200


def test_a_tile_let_go_and_a_message_pressed_twice_reach_the_app(app, monkeypatch):
    main, client = app
    asked = []
    monkeypatch.setattr(main, "_open_page_widget", lambda target: (asked.append(target), {"ok": True})[1])
    client.post("/agents/Robo/page-widget?x=300&y=-20")
    client.post("/agents/Robo/page-widget?focus=1")
    assert asked == ["Robo?action=page&x=300&y=-20", "Robo?action=focus"]
    assert client.post("/agents/Nobody/page-widget?x=1&y=1").status_code == 404


def test_a_voice_session_can_open_beside_a_terminal_without_taking_its_place(behind):
    main, client, *_ = behind
    _register(client, "codex-1", "codex")
    view = client.post("/agents/Robo/sessions/voice", json={"runtime": "claude", "default": False}).json()
    assert view["default"] == "codex-1" and len(view["sessions"]) == 2


def test_the_widget_opened_again_goes_on_with_its_conversation_until_a_new_one_is_asked_for(behind, tmp_path, monkeypatch):
    from cli import voice_session as v
    main, client, lines, *_ = behind
    monkeypatch.setattr(v, "VOICE_DIR", tmp_path / "voice")
    convs = [f"{i}" * 8 + "-1111-4111-8111-111111111111" for i in range(1, 5)]

    def run_las(line, cwd):
        lines.append(line)
        client.post("/agents/Robo/sessions", json={"sid": f"temp-{len(lines)}", "runtime": "claude", "pid": 7, "cwd": "/x",
                                                   "detached": {"command": f"las voice-turn claude {convs[len(lines) - 1]}", "log": "l"}})
        return "connected"
    monkeypatch.setattr(main, "_run_las", run_las)

    def again():
        client.delete("/agents/Robo/temp-session")
        client.post("/agents/Robo/temp-session")
        return lines[-1]
    client.post("/agents/Robo/temp-session")
    v.set_id(convs[0], "talk-1")   # a turn ran
    assert again().endswith("--resume talk-1")
    v.set_id(convs[1], "talk-1")   # what opening it with --resume does
    assert again().endswith("--resume talk-1")
    v.clear(convs[2])              # "nueva conversación", and nothing since
    assert "--resume" not in again()
