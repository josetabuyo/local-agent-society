"""`las pair`: one pasted line joins two machines (cli/commands/pair.py)."""
from click.testing import CliRunner

import cli.commands.pair as p

KEY = "ab" * 32


def test_codes_survive_what_a_chat_does_to_them():
    assert p.parse_code(f"vxfriend:joel-win:{KEY}") == ("joel-win", KEY)
    assert p.parse_code(f'  "vxfriend:Joel-Win:{KEY.upper()}"\n') == ("joel-win", KEY)
    assert p.parse_code(f"vxfriend:joel-win:{KEY[:-1]}") is None
    assert p.parse_code("hola") is None


def test_pair_without_a_code_shows_mine_and_with_one_adds_the_friend(monkeypatch, tmp_path):
    monkeypatch.setattr(p, "my_code", lambda: f"vxfriend:ba-mac:{'cd' * 32}")
    monkeypatch.setattr(p, "copy_to_clipboard", lambda t: True)
    monkeypatch.setattr(p, "vortexia_dir", lambda: tmp_path)
    monkeypatch.setattr(p, "include_in_relay", lambda name: False)
    calls = []

    class Done:
        returncode, stdout, stderr = 0, "Paired", ""
    monkeypatch.setattr(p.subprocess, "run", lambda argv, **kw: (calls.append(argv), Done())[1])
    r = CliRunner().invoke(p.pair, [])
    assert r.exit_code == 0 and f"vxfriend:ba-mac:{'cd' * 32}" in r.output and "copied" in r.output
    r = CliRunner().invoke(p.pair, [f"vxfriend:joel-win:{KEY}"])
    assert r.exit_code == 0, r.output
    assert calls[-1] == ["node", "src/index.js", "friends", "add", "joel-win", KEY, "--label", "joel-win"]
    assert "Paired with joel-win" in r.output
    r = CliRunner().invoke(p.pair, [f"vxfriend:ba-mac:{'cd' * 32}"])
    assert r.exit_code == 1 and "own code" in r.output


def test_a_new_friend_joins_the_relayed_environments_once(tmp_path, monkeypatch):
    monkeypatch.setattr(p, "vortexia_dir", lambda: tmp_path)
    (tmp_path / "vortexia.env").write_text("VORTEXIA_ENV_NAME=ba-mac\nVORTEXIA_RELAY_ENV_NAMES=ba-mac,uy-mac\n")
    assert p.include_in_relay("joel-win")
    assert "VORTEXIA_RELAY_ENV_NAMES=ba-mac,uy-mac,joel-win" in (tmp_path / "vortexia.env").read_text()
    assert not p.include_in_relay("joel-win"), "already there: no restart"
    (tmp_path / "vortexia.env").write_text("VORTEXIA_ENV_NAME=joel-win\n")
    assert p.include_in_relay("ba-mac")
    assert "VORTEXIA_RELAY_ENV_NAMES=joel-win,ba-mac" in (tmp_path / "vortexia.env").read_text()
