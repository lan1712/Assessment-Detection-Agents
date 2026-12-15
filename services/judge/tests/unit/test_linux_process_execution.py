from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

import sandbox.linux_process_execution as mod


def test_read_metadata(tmp_path):
    path = tmp_path / "result.meta"
    path.write_bytes(b"exitcode:0\n")
    path.chmod(0o600)

    assert mod.read_metadata(path) == b"exitcode:0\n"


def test_metadata_symlink_rejected(tmp_path):
    target = tmp_path / "target"
    target.write_bytes(b"exitcode:0\n")

    path = tmp_path / "result.meta"
    path.symlink_to(target)

    with pytest.raises(mod.LinuxProcessError):
        mod.read_metadata(path)


def test_metadata_oversized(tmp_path):
    path = tmp_path / "result.meta"
    path.write_bytes(b"x" * 16385)
    path.chmod(0o600)

    with pytest.raises(mod.LinuxProcessError):
        mod.read_metadata(path)


def test_metadata_empty(tmp_path):
    path = tmp_path / "result.meta"
    path.touch(mode=0o600)

    with pytest.raises(mod.LinuxProcessError):
        mod.read_metadata(path)


def test_metadata_hardlink(tmp_path):
    path = tmp_path / "result.meta"
    path.write_bytes(b"exitcode:0\n")
    path.chmod(0o600)

    (tmp_path / "link").hardlink_to(path)

    with pytest.raises(mod.LinuxProcessError):
        mod.read_metadata(path)


def test_metadata_directory_rejected(tmp_path):
    with pytest.raises(mod.LinuxProcessError):
        mod.read_metadata(tmp_path)


def test_metadata_insecure_mode(tmp_path):
    path = tmp_path / "result.meta"
    path.write_bytes(b"exitcode:0\n")
    path.chmod(0o666)

    with pytest.raises(mod.LinuxProcessError):
        mod.read_metadata(path)


@pytest.mark.parametrize("argv", [
    (),
    ("/bin/sh", "-c", "echo unsafe"),
    ("/usr/bin/python3", "main.py"),
    ("/usr/local/bin/isolate", "--run"),
])
def test_invalid_command_rejected(argv):
    with pytest.raises(mod.LinuxProcessError):
        mod.run_control(argv)


def test_control_success(monkeypatch):
    process = MagicMock()
    process.wait.return_value = 0

    launch = MagicMock(return_value=process)
    monkeypatch.setattr(mod.subprocess, "Popen", launch)

    mod.run_control((
        "/usr/local/bin/isolate",
        "--cg",
        "--box-id=0",
        "--cleanup",
    ))

    assert launch.call_args.kwargs["shell"] is False
    assert launch.call_args.kwargs["close_fds"] is True

    process.wait.assert_called_once_with(timeout=10)


def test_control_nonzero(monkeypatch):
    process = MagicMock()
    process.wait.return_value = 1

    monkeypatch.setattr(
        mod.subprocess, "Popen",
        MagicMock(return_value=process),
    )

    with pytest.raises(mod.LinuxProcessError):
        mod.run_control((
            "/usr/local/bin/isolate",
            "--cg",
            "--box-id=0",
            "--cleanup",
        ))


def test_control_timeout_cancels(monkeypatch):
    process = MagicMock()
    process.wait.side_effect = mod.subprocess.TimeoutExpired(
        "isolate", 10
    )

    monkeypatch.setattr(
        mod.subprocess, "Popen",
        MagicMock(return_value=process),
    )

    cancel = MagicMock()
    monkeypatch.setattr(mod, "cancel_and_reap", cancel)

    with pytest.raises(mod.LinuxProcessError):
        mod.run_control((
            "/usr/local/bin/isolate",
            "--cg",
            "--box-id=0",
            "--cleanup",
        ))

    cancel.assert_called_once_with(
        process,
        terminate_timeout=2,
        kill_timeout=3,
    )


def test_execution_capture(monkeypatch, tmp_path):
    from sandbox.language_adapters import get_language_adapter
    from sandbox.resource_profiles import get_resource_profile

    metadata = tmp_path / "result.meta"

    process = MagicMock()
    process.pid = 123
    process.stdout.fileno.return_value = 10

    def launch(argv, **kwargs):
        assert argv[0] == "/usr/local/bin/isolate"
        assert kwargs["shell"] is False
        assert kwargs["close_fds"] is True
        assert kwargs["stdin"].read() == b"42\n"

        metadata.write_bytes(b"exitcode:0\n")
        metadata.chmod(0o600)

        return process

    monkeypatch.setattr(mod.subprocess, "Popen", launch)

    fifo = MagicMock()
    fifo.reader_fd = 11

    context = MagicMock()
    context.__enter__.return_value = fifo

    monkeypatch.setattr(
        mod, "FifoCapture",
        MagicMock(return_value=context),
    )

    capture = SimpleNamespace(
        stdout=b"42\n",
        stdout_overflow=False,
        stderr_overflow=False,
        complete=True,
    )

    supervisor = MagicMock(
        return_value=SimpleNamespace(
            capture=capture,
            returncode=0,
            cancellation=None,
        )
    )

    monkeypatch.setattr(
        mod, "supervise_execution", supervisor
    )

    result = mod.execute_phase(
        adapter=get_language_adapter("python"),
        profile=get_resource_profile(
            "python", "python-v1"
        ),
        phase="run",
        stdin=b"42\n",
        metadata_path=metadata,
        capture_directory=tmp_path,
    )

    assert result.stdout == b"42\n"
    assert result.returncode == 0
    assert result.capture_complete is True
    assert result.metadata == b"exitcode:0\n"

    fifo.watch.assert_called_once_with(123)
    process.stdout.close.assert_called_once()


def test_stale_metadata_rejected(tmp_path):
    from sandbox.language_adapters import get_language_adapter
    from sandbox.resource_profiles import get_resource_profile

    metadata = tmp_path / "result.meta"
    metadata.touch()

    with pytest.raises(mod.LinuxProcessError):
        mod.execute_phase(
            adapter=get_language_adapter("python"),
            profile=get_resource_profile(
                "python", "python-v1"
            ),
            phase="run",
            stdin=b"",
            metadata_path=metadata,
            capture_directory=tmp_path,
        )


@pytest.mark.parametrize("stream", ["stdout", "stderr"])
@pytest.mark.parametrize("mode", [
    "natural", "terminated", "forced", "missing", "mismatch",
])
def test_overflow_reaping(monkeypatch, tmp_path, stream, mode):
    from sandbox.process_cancellation import CancellationResult
    from sandbox.language_adapters import get_language_adapter
    from sandbox.resource_profiles import get_resource_profile

    metadata = tmp_path / "result.meta"

    process = MagicMock()
    process.pid = 123
    process.stdout.fileno.return_value = 10

    def launch(argv, **kwargs):
        assert argv[0] == "/usr/local/bin/isolate"
        assert kwargs["shell"] is False
        assert kwargs["close_fds"] is True
        assert kwargs["stdin"].read() == b"42\n"

        metadata.write_bytes(b"exitcode:0\n")
        metadata.chmod(0o600)

        return process

    monkeypatch.setattr(mod.subprocess, "Popen", launch)

    fifo = MagicMock()
    fifo.reader_fd = 11

    context = MagicMock()
    context.__enter__.return_value = fifo

    monkeypatch.setattr(
        mod, "FifoCapture",
        MagicMock(return_value=context),
    )

    capture = SimpleNamespace(
        stdout=b"42\n",
        stdout_overflow=stream == "stdout",
        stderr_overflow=stream == "stderr",
        complete=False,
    )

    cancellation = CancellationResult(
        returncode=1 if mode == "mismatch" else 0,
        terminate_sent=mode in ("terminated", "forced"),
        kill_sent=mode == "forced",
    )

    if mode == "missing":
        cancellation = None

    supervisor = MagicMock(
        return_value=SimpleNamespace(
            capture=capture,
            returncode=0,
            cancellation=cancellation,
        )
    )

    monkeypatch.setattr(
        mod, "supervise_execution", supervisor
    )

    if mode in ("forced", "missing", "mismatch"):
        monkeypatch.setattr(mod, "_cancel", MagicMock())

        with pytest.raises(mod.LinuxProcessError):
            mod.execute_phase(
                adapter=get_language_adapter("python"),
                profile=get_resource_profile(
                    "python", "python-v1"
                ),
                phase="run",
                stdin=b"42\n",
                metadata_path=metadata,
                capture_directory=tmp_path,
            )

        return

    result = mod.execute_phase(
        adapter=get_language_adapter("python"),
        profile=get_resource_profile(
            "python", "python-v1"
        ),
        phase="run",
        stdin=b"42\n",
        metadata_path=metadata,
        capture_directory=tmp_path,
    )

    assert result.stdout == b"42\n"
    assert result.returncode == 0
    assert result.capture_complete is False
    assert result.stdout_overflow is (stream == "stdout")
    assert result.stderr_overflow is (stream == "stderr")
    assert result.metadata == b"exitcode:0\n"

    fifo.watch.assert_called_once_with(123)
    process.stdout.close.assert_called_once()
