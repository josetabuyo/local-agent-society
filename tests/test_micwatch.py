import sys

import backend.micwatch as mw


def test_the_widget_and_the_os_listeners_do_not_count():
    assert not mw.counts("/System/Library/PrivateFrameworks/CoreSpeech.framework/corespeechd")
    assert not mw.counts("/x/Local Agent Society.app/Contents/Frameworks/Local Agent Society Helper.app/Contents/MacOS/Local Agent Society Helper")
    assert not mw.counts("")


def test_a_terminal_voice_mode_or_a_call_counts():
    assert mw.counts("/Users/x/.local/bin/claude")
    assert mw.counts("/Users/x/.codex/packages/standalone/current/bin/codex")
    assert mw.counts("C:\\Program Files\\Zoom\\bin\\Zoom.exe")
    assert not mw.counts("C:\\Program Files\\Zoom\\bin\\Zoom.exe", {"zoom"})


def test_capturing_never_raises(monkeypatch):
    monkeypatch.setattr(mw, "_mac_capturing", lambda: 1 / 0)
    monkeypatch.setattr(mw, "_win_capturing", lambda: 1 / 0)
    assert mw.capturing() == []


def test_talking_apps_names_each_app_once(monkeypatch):
    monkeypatch.setattr(mw, "capturing", lambda: [(1, "/bin/claude"), (2, "/bin/claude"), (3, "corespeechd")])
    assert mw.talking_apps() == ["claude"]


def test_a_truncated_widget_name_is_still_the_widget():
    # uy-mac, 2026-12-04: ps printed "(Local Agent Soci)" for the widget's own dictation
    assert not mw.counts("(Local Agent Soci)")
    assert not mw.counts("/Applications/Local Agent Society.app/Contents/Frameworks/Local Agent Society Helper (Renderer)")
    assert mw.counts("claude")
