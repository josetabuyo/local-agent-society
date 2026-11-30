"""The few OS primitives that differ between macOS and Windows (docs/WINDOWS.md).

Everything platform-specific that is not a whole subsystem (terminals, services)
goes through here, so callers stay one code path.
"""
from __future__ import annotations

import os
import signal
import subprocess
import sys

WINDOWS = sys.platform == "win32"


def try_lock_exclusive(handle) -> bool:
    """Non-blocking exclusive lock on an open file; False if another process holds it.

    Held until the handle is closed (or the process dies), on both systems."""
    try:
        if WINDOWS:
            import msvcrt
            handle.seek(0)
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return True
    except OSError:
        return False


def hang_up(pid: int) -> None:
    """End a session process the way closing its window would.

    POSIX: SIGHUP (the terminal-closed signal). Windows has no SIGHUP: the
    whole process tree is ended, which is what closing a console does."""
    if WINDOWS:
        subprocess.run(["taskkill", "/PID", str(pid), "/T", "/F"], capture_output=True)
    else:
        os.kill(pid, signal.SIGHUP)


def login_shell_argv(command: str) -> list[str]:
    """argv that runs `command` with the user's normal environment (PATH, tools)."""
    if WINDOWS:
        return ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", command]
    return [os.environ.get("SHELL") or "/bin/zsh", "-lc", command]


def open_url(url: str) -> None:
    """Hand a URL (localagentsociety://…, file://…, https://…) to the OS, like a double-click."""
    if WINDOWS:
        try:
            os.startfile(url)  # type: ignore[attr-defined]
        except OSError:
            pass
    else:
        subprocess.run(["open", url], check=False)


def las_executable() -> str | None:
    """This very `las` (the one running), else the one on PATH, as a runnable file.

    On Windows a console script is `las.exe`, and sys.argv[0] may come without the
    suffix. The path is returned with forward slashes there: Claude Code runs hook
    commands through Git Bash, which reads backslashes as escapes."""
    import shutil
    from pathlib import Path
    me = Path(sys.argv[0]) if sys.argv and sys.argv[0] else None
    if WINDOWS:
        candidates = [me.with_suffix(".exe")] if me and me.stem == "las" else []
        candidates.append(Path(sys.executable).parent / "las.exe")
        found = next((c for c in candidates if c.is_file()), None) or (shutil.which("las") and Path(shutil.which("las")))
        return found.absolute().as_posix() if found else None
    if me and me.name == "las" and os.access(me, os.X_OK):
        return str(me.absolute())
    found = shutil.which("las")
    return found if found and Path(found).name == "las" else None


def pid_alive(pid) -> bool:
    """Is process `pid` running? Never signals it.

    POSIX: kill(pid, 0). On Windows os.kill(pid, 0) is not a probe: 0 is
    CTRL_C_EVENT, and any other value terminates the process. Ask the kernel."""
    try:
        pid = int(pid)
    except (TypeError, ValueError):
        return False
    if pid <= 0:
        return False
    if WINDOWS:
        import ctypes
        from ctypes import wintypes
        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel32.OpenProcess.restype = wintypes.HANDLE
        handle = kernel32.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
        if not handle:
            return ctypes.get_last_error() == 5  # access denied: it exists
        try:
            code = wintypes.DWORD()
            ok = kernel32.GetExitCodeProcess(handle, ctypes.byref(code))
            return bool(ok) and code.value == 259  # STILL_ACTIVE
        finally:
            kernel32.CloseHandle(handle)
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


def terminate(pid) -> None:
    """Ask process `pid` to end (SIGTERM; on Windows, end it and its children)."""
    if WINDOWS:
        subprocess.run(["taskkill", "/PID", str(int(pid)), "/T", "/F"], capture_output=True)
    else:
        os.kill(int(pid), signal.SIGTERM)
