"""Windows port (docs/WINDOWS.md): the logon supervisor and the OS shims, testable on any OS."""
import sys
import threading

import cli.oscompat as o
import cli.winservice as w


def test_supervisor_restarts_a_child_that_dies_and_stops_on_the_stop_file(tmp_path, monkeypatch):
    monkeypatch.setattr(w, "STATE", tmp_path)
    monkeypatch.setattr(w, "STOP_FILE", tmp_path / "winservice.stop")
    monkeypatch.setattr(w, "PID_FILE", tmp_path / "winservice.pid")
    monkeypatch.setattr(w, "LOG_DIR", tmp_path / "logs")
    marker = tmp_path / "runs.txt"
    specs = {
        "flaky": {"argv": [sys.executable, "-c", f"open(r'{marker}', 'a').write('x')"], "cwd": tmp_path, "env": None},
        "steady": {"argv": [sys.executable, "-c", "import time; time.sleep(60)"], "cwd": tmp_path, "env": None},
    }
    naps = []

    def nap(s):
        naps.append(s)
        if len(naps) > 12:
            w.STOP_FILE.write_text("stop")
        import time
        time.sleep(0.05)

    t = threading.Thread(target=w.supervise, args=(specs,), kwargs={"sleep": nap})
    t.start()
    t.join(30)
    assert not t.is_alive(), "the stop file ends the supervisor"
    assert marker.read_text().count("x") >= 2, "a child that exits is started again"
    assert 1 in naps, "with a backoff before the restart"
    assert not w.PID_FILE.exists()
    assert (tmp_path / "logs" / "steady.win.log").exists()


def test_the_logon_task_runs_the_supervisor_from_the_repo_without_a_console():
    cmd = w.task_command()
    assert cmd.endswith("-m cli.winservice supervise")
    assert set(w.children()) == {"backend", "vortexia"}
    backend = w.children()["backend"]
    assert backend["argv"][-4:] == ["--host", "127.0.0.1", "--port", "8700"] and backend["cwd"].name == "backend"


def test_exclusive_lock_is_held_until_the_handle_closes(tmp_path):
    a = open(tmp_path / "l", "a")
    assert o.try_lock_exclusive(a)
    if sys.platform != "win32":
        import subprocess
        probe = ("import sys; sys.path.insert(0, %r); import cli.oscompat as o; "
                 "print(o.try_lock_exclusive(open(%r, 'a')))") % (str(w.REPO), str(tmp_path / "l"))
        assert subprocess.run([sys.executable, "-c", probe], capture_output=True, text=True).stdout.strip() == "False"
    a.close()


def test_login_shell_and_las_executable_per_os(monkeypatch):
    monkeypatch.setattr(o, "WINDOWS", True)
    assert o.login_shell_argv("las x")[:2] == ["powershell.exe", "-NoProfile"]
    monkeypatch.setattr(o, "WINDOWS", False)
    monkeypatch.setenv("SHELL", "/bin/zsh")
    assert o.login_shell_argv("las x") == ["/bin/zsh", "-lc", "las x"]


def test_the_backend_gets_this_machines_federation_name_from_vortexia_env(tmp_path, monkeypatch):
    monkeypatch.setenv("VORTEXIA_ROOT", str(tmp_path))
    monkeypatch.delenv("VORTEXIA_ENV_NAME", raising=False)
    assert "VORTEXIA_ENV_NAME" not in w.children()["backend"]["env"]
    (tmp_path / "vortexia.env").write_text("# x\nVORTEXIA_ENV_NAME=ba-win\nVORTEXIA_NOSTR_SECRET_KEY=s\n")
    assert w.children()["backend"]["env"]["VORTEXIA_ENV_NAME"] == "ba-win"


def test_pid_alive_probes_without_signalling():
    import os
    import subprocess as sp
    assert o.pid_alive(os.getpid())
    gone = sp.Popen([sys.executable, "-c", "pass"]); gone.wait()
    assert not o.pid_alive(gone.pid)
    assert not o.pid_alive(None) and not o.pid_alive("x") and not o.pid_alive(0)
