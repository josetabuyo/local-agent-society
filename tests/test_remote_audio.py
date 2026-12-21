"""A recording for an agent on another computer travels inside one message (`[las-audio] {json}`), and that
computer's LAS turns it back into an audio message; a recording dropped on part of a page carries that text."""
import base64
import json
import sys
import threading
from pathlib import Path
from urllib.parse import quote

import pytest
from fastapi.testclient import TestClient


class _NoStartThread(threading.Thread):
    def start(self):
        pass


@pytest.fixture
def main(tmp_path, monkeypatch):
    sys.path.insert(0, str(Path(__file__).parent.parent))
    sys.modules.pop("backend.main", None)
    monkeypatch.setattr(threading, "Thread", _NoStartThread)
    import backend.main as main
    monkeypatch.undo()
    monkeypatch.setattr(main, "REGISTRY_FILE", tmp_path / "registry.json")
    from cli import audio_store
    monkeypatch.setattr(audio_store, "AUDIO_DIR", tmp_path / "audio")
    monkeypatch.setattr(main, "_maintain_audio_later", lambda agent: None)
    monkeypatch.setattr(main, "_me", lambda: {"name": "ba-mac", "fingerprint": ""})
    sent = []
    monkeypatch.setattr(main, "_route_send", lambda **kw: sent.append(kw) or {"injected": True})
    main._sent = sent
    for name, locale in (("dev-LAS", "es-AR"), ("Ana", "es-AR")):
        d = tmp_path / name
        d.mkdir()
        (d / ".las-agent.json").write_text(json.dumps({"name": name, "locale": locale}))
    main.save_json(main.REGISTRY_FILE, {n: {"path": str(tmp_path / n)} for n in ("dev-LAS", "Ana")})
    return main


OPUS = b"\x1aE\xdf\xa3" + b"o" * 2000   # a webm header and some bytes: the backend never decodes it


def test_a_recording_for_another_computer_travels_inside_one_message(main, monkeypatch):
    monkeypatch.setattr(main, "_rules_for", lambda env: [{"local": "dev-LAS", "remote": "*"}])
    r = TestClient(main.app).post("/agents/LasDev@javi-dev/voice?lang=es&duration_ms=4200", content=OPUS,
                                  headers={"content-type": "audio/webm", "x-las-about": quote("[Ana — Plan]\n«la fila 3»")})
    assert r.status_code == 200 and r.json()["from"] == "dev-LAS", "sent as the agent the rules let talk to that computer"
    (kw,) = main._sent
    assert kw["to"] == "LasDev@javi-dev" and kw["sender"] == "dev-LAS"
    payload = json.loads(kw["message"].split(main.AUDIO_MARK, 1)[1])
    assert base64.b64decode(payload["data"]) == OPUS
    assert payload["sender"] == "dev-LAS@ba-mac" and payload["mime"] == "audio/webm" and payload["duration_ms"] == 4200
    assert payload["about"] == "[Ana — Plan]\n«la fila 3»"


def test_too_big_or_raw_for_another_computer_is_refused(main):
    c = TestClient(main.app)
    assert c.post("/agents/X@javi-dev/voice", content=b"RIFF" + b"0" * 100, headers={"content-type": "audio/wav"}).status_code == 415
    big = c.post("/agents/X@javi-dev/voice", content=b"0" * (main.REMOTE_AUDIO_MAX_BYTES + 1), headers={"content-type": "audio/webm"})
    assert big.status_code == 413 and "half a minute" in big.json()["detail"]
    assert main._sent == []


def test_the_carrier_becomes_an_audio_message_here_once(main):
    payload = {"v": 1, "to": "Ana", "sender": "LasDev@javi-dev", "mime": "audio/webm", "lang": "es", "duration_ms": 4200,
               "about": "«la fila 3»", "data": base64.b64encode(OPUS).decode()}
    env = {"id": "m1", "to": "Ana", "text": "🎙 Audio de LasDev@javi-dev\n" + main.AUDIO_MARK + json.dumps(payload)}
    main._receive_audio(env)
    main._receive_audio(env)   # seen twice (agent inbox and a session's): delivered once
    (kw,) = main._sent
    assert kw["to"] == "Ana" and kw["kind"] == "audio" and kw["via"] == "LasDev@javi-dev"
    assert "desde LasDev@javi-dev" in kw["message"] and "«la fila 3»" in kw["message"]
    kept = Path(kw["audio"]["path"])
    assert kept.read_bytes() == OPUS and kept.suffix == ".webm"
    side = json.loads(Path(kw["audio"]["meta"]).read_text())
    assert side["origin"] == "remote" and side["about"] == "«la fila 3»" and side["duration_ms"] == 4200


def test_a_recording_dropped_on_a_block_says_what_it_is_about(main):
    wav = b"RIFF" + (36 + 6).to_bytes(4, "little") + b"WAVEfmt " + (16).to_bytes(4, "little") + (1).to_bytes(2, "little") \
        + (1).to_bytes(2, "little") + (48000).to_bytes(4, "little") + (144000).to_bytes(4, "little") + (3).to_bytes(2, "little") \
        + (24).to_bytes(2, "little") + b"data" + (6).to_bytes(4, "little") + b"\0" * 6
    r = TestClient(main.app).post("/agents/Ana/voice?origin=page", content=wav,
                                  headers={"content-type": "audio/wav", "x-las-about": quote("[Ana — Plan]\n| paso | estado |")})
    assert r.status_code == 200
    (kw,) = main._sent
    assert "Habla sobre esto" in kw["message"] and "| paso | estado |" in kw["message"]
    assert kw["audio"]["about"] == "[Ana — Plan]\n| paso | estado |"
