import pytest

from execution.models import ExecutionStatus
from sandbox.runtime_evidence import classify_runtime


NORMAL = (
    b"time:0.031\n"
    b"time-wall:0.036\n"
    b"cg-mem:3968\n"
    b"exitcode:0\n"
)


def classify(**overrides):
    kwargs = {
        "returncode": 0,
        "metadata": NORMAL,
        "stdout": b"42\n",
        "stdout_overflow": False,
        "stderr_overflow": False,
        "capture_complete": True,
        "cleanup_confirmed": True,
    }

    kwargs.update(overrides)

    return classify_runtime(**kwargs)


def test_success():
    result = classify()

    assert result.status is ExecutionStatus.SUCCESS
    assert result.stdout == "42\n"
    assert result.runtime_ms == 31
    assert result.wall_time_ms == 36
    assert result.memory_kib == 3968


def test_runtime_error():
    result = classify(
        returncode=1,
        metadata=NORMAL.replace(
            b"exitcode:0",
            b"exitcode:7\nstatus:RE",
        ),
    )

    assert result.status is ExecutionStatus.RUNTIME_ERROR


def test_timeout():
    result = classify(
        returncode=1,
        metadata=(
            b"time:2.010\n"
            b"time-wall:2.020\n"
            b"cg-mem:4096\n"
            b"status:TO\n"
            b"killed:1\n"
        ),
    )

    assert result.status is ExecutionStatus.TIME_LIMIT


def test_memory_limit():
    result = classify(
        returncode=1,
        metadata=(
            b"time:0.100\n"
            b"time-wall:0.120\n"
            b"cg-mem:131072\n"
            b"status:SG\n"
            b"exitsig:9\n"
            b"cg-oom-killed:1\n"
        ),
    )

    assert result.status is ExecutionStatus.MEMORY_LIMIT


def test_signal_without_oom_is_runtime_error():
    result = classify(
        returncode=1,
        metadata=NORMAL.replace(
            b"exitcode:0",
            b"exitsig:9\nstatus:SG",
        ),
    )

    assert result.status is ExecutionStatus.RUNTIME_ERROR


@pytest.mark.parametrize(
    "stream",
    ["stdout_overflow", "stderr_overflow"],
)
def test_confirmed_output_limit(stream):
    result = classify(
        **{
            stream: True,
            "returncode": 1,
            "capture_complete": False,
            "metadata": NORMAL.replace(
                b"exitcode:0",
                b"status:SG\nexitsig:15\nkilled:1",
            ),
        }
    )

    assert result.status is ExecutionStatus.OUTPUT_LIMIT
    assert result.output_truncated


@pytest.mark.parametrize(
    "overrides",
    [
        {"cleanup_confirmed": False},
        {"capture_complete": False},
        {"returncode": 2},
        {"returncode": -9},
        {"returncode": 1},
        {"metadata": b""},
        {"metadata": b"exitcode:0\n"},
        {"metadata": b"status:XX\n"},
        {"metadata": NORMAL.replace(
            b"exitcode:0", b"exitcode:7"
        )},
        {"stdout": b"\xff"},
        {"stdout": b"x" * 1048577},
        {"stdout_overflow": True,
         "cleanup_confirmed": False},
        {"stderr_overflow": True,
         "metadata": b"status:XX\n"},
    ],
)
def test_uncertain_evidence_fails_closed(overrides):
    result = classify(**overrides)

    assert result.status is ExecutionStatus.TECHNICAL_ERROR
    assert result.runtime_ms is None
    assert result.memory_kib is None
    assert result.stdout == ""


def test_conflicting_memory_and_timeout():
    result = classify(
        returncode=1,
        metadata=NORMAL.replace(
            b"exitcode:0",
            b"status:TO\ncg-oom-killed:1",
        ),
    )

    assert result.status is ExecutionStatus.TECHNICAL_ERROR


def test_exact_output_limit_is_not_overflow():
    result = classify(stdout=b"x" * 1048576)

    assert result.status is ExecutionStatus.SUCCESS
    assert not result.output_truncated



@pytest.mark.parametrize(
    "stream", ["stdout_overflow", "stderr_overflow"]
)
def test_natural_exit_overflow(stream):
    result = classify(
        **{
            stream: True,
            "capture_complete": False,
        }
    )

    assert result.status is ExecutionStatus.OUTPUT_LIMIT
    assert result.output_truncated is True
    assert result.runtime_ms == 31
    assert result.memory_kib == 3968


@pytest.mark.parametrize("overrides", [
    {"returncode": 1},
    {"returncode": -9},
    {"cleanup_confirmed": False},
    {"metadata": NORMAL.replace(
        b"exitcode:0", b"exitcode:7"
    )},
    {"metadata": NORMAL + b"killed:1\\n"},
    {"metadata": NORMAL.replace(
        b"exitcode:0", b"status:TO\\nkilled:1"
    ), "returncode": 1},
    {"metadata": NORMAL.replace(
        b"exitcode:0",
        b"status:SG\\nexitsig:9\\ncg-oom-killed:1"
    ), "returncode": 1},
])
def test_natural_exit_overflow_invalid_evidence(overrides):
    result = classify(stdout_overflow=True, **overrides)

    assert result.status is ExecutionStatus.TECHNICAL_ERROR
