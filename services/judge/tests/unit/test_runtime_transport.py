from unittest.mock import Mock

import pytest

from execution.models import (
    ExecutionResult,
    ExecutionStatus,
    PreparationStatus,
)
from sandbox.language_adapters import get_language_adapter
from sandbox.resource_profiles import get_resource_profile
from sandbox.runtime_transport import (
    PhaseEvidence,
    IsolateRuntimeTransport,
)


def evidence(
    *,
    returncode=0,
    metadata=None,
    stdout=b"42\n",
    artifact=None,
    cleanup_confirmed=True,
):
    if metadata is None:
        metadata = (
            b"time:0.031\n"
            b"time-wall:0.036\n"
            b"cg-mem:3968\n"
            b"exitcode:0\n"
        )

    return PhaseEvidence(
        returncode=returncode,
        metadata=metadata,
        stdout=stdout,
        stdout_overflow=False,
        stderr_overflow=False,
        capture_complete=True,
        cleanup_confirmed=cleanup_confirmed,
        artifact=artifact,
    )


@pytest.fixture
def driver():
    result = Mock()
    result.acquire.return_value = None
    result.release.return_value = None
    result.quarantine.return_value = None
    return result


@pytest.fixture
def cpp():
    return (
        get_language_adapter("cpp"),
        get_resource_profile("cpp", "cpp-v1"),
    )


@pytest.fixture
def python():
    return (
        get_language_adapter("python"),
        get_resource_profile("python", "python-v1"),
    )


def test_cpp_compile_once(driver, cpp):
    driver.execute.side_effect = [
        evidence(artifact=b"compiled"),
        evidence(),
        evidence(),
    ]

    transport = IsolateRuntimeTransport(driver=driver)

    adapter, profile = cpp

    result = transport.prepare(
        adapter, profile, "int main() {}"
    )

    assert result.status is PreparationStatus.SUCCESS

    for value in ("1\n", "2\n"):
        result = transport.run(adapter, profile, value)

        assert result.status is ExecutionStatus.SUCCESS

    assert driver.execute.call_count == 3

    calls = driver.execute.call_args_list

    assert calls[0].kwargs["phase"] == "prepare"
    assert calls[0].kwargs["source"] == b"int main() {}"
    assert calls[0].kwargs["artifact"] is None

    for call in calls[1:]:
        assert call.kwargs["phase"] == "run"
        assert call.kwargs["source"] is None
        assert call.kwargs["artifact"] == b"compiled"

    assert calls[1].kwargs["stdin"] == b"1\n"
    assert calls[2].kwargs["stdin"] == b"2\n"

    driver.acquire.assert_called_once()

    transport.cleanup()

    driver.release.assert_called_once()


def test_python_source_reuse(driver, python):
    driver.execute.side_effect = [
        evidence(),
        evidence(),
        evidence(),
    ]

    adapter, profile = python
    transport = IsolateRuntimeTransport(driver=driver)

    assert transport.prepare(
        adapter, profile, "print(42)"
    ).status is PreparationStatus.SUCCESS

    for _ in range(2):
        assert transport.run(
            adapter, profile, ""
        ).status is ExecutionStatus.SUCCESS

    for call in driver.execute.call_args_list:
        assert call.kwargs["source"] == b"print(42)"
        assert call.kwargs["artifact"] is None

    transport.cleanup()


def test_compile_error(driver, cpp):
    driver.execute.return_value = evidence(
        returncode=1,
        metadata=(
            b"time:0.031\n"
            b"time-wall:0.036\n"
            b"cg-mem:3968\n"
            b"exitcode:1\n"
            b"status:RE\n"
        ),
    )

    transport = IsolateRuntimeTransport(driver=driver)

    adapter, profile = cpp

    result = transport.prepare(
        adapter, profile, "invalid"
    )

    assert result.status is PreparationStatus.COMPILE_ERROR

    result = transport.run(adapter, profile, "")

    assert result.status is ExecutionStatus.TECHNICAL_ERROR

    assert driver.execute.call_count == 1

    transport.cleanup()


@pytest.mark.parametrize(
    "artifact",
    [None, b"", b"x" * (16 * 1024 * 1024 + 1)],
)
def test_invalid_cpp_artifact(driver, cpp, artifact):
    driver.execute.return_value = evidence(
        artifact=artifact
    )

    transport = IsolateRuntimeTransport(driver=driver)

    result = transport.prepare(
        *cpp, "int main() {}"
    )

    assert result.status is PreparationStatus.TECHNICAL_ERROR

    transport.cleanup()


def test_cleanup_failure_quarantines(driver, cpp):
    driver.execute.return_value = evidence(
        cleanup_confirmed=False
    )

    transport = IsolateRuntimeTransport(driver=driver)

    result = transport.prepare(
        *cpp, "int main() {}"
    )

    assert result.status is PreparationStatus.TECHNICAL_ERROR

    driver.quarantine.assert_called_once()

    with pytest.raises(RuntimeError):
        transport.cleanup()

    driver.release.assert_not_called()


def test_driver_exception_quarantines(driver, cpp):
    driver.execute.side_effect = OSError("private path")

    transport = IsolateRuntimeTransport(driver=driver)

    result = transport.prepare(
        *cpp, "int main() {}"
    )

    assert result.status is PreparationStatus.TECHNICAL_ERROR

    driver.quarantine.assert_called_once()


def test_acquire_failure_does_not_execute(driver, cpp):
    driver.acquire.side_effect = RuntimeError("busy")

    transport = IsolateRuntimeTransport(driver=driver)

    result = transport.prepare(
        *cpp, "int main() {}"
    )

    assert result.status is PreparationStatus.TECHNICAL_ERROR

    driver.execute.assert_not_called()

    transport.cleanup()

    driver.release.assert_not_called()


def test_run_before_prepare(driver, cpp):
    transport = IsolateRuntimeTransport(driver=driver)

    result = transport.run(*cpp, "")

    assert result.status is ExecutionStatus.TECHNICAL_ERROR

    driver.execute.assert_not_called()


def test_profile_change_rejected(driver, cpp, python):
    driver.execute.return_value = evidence(
        artifact=b"compiled"
    )

    transport = IsolateRuntimeTransport(driver=driver)

    assert transport.prepare(
        *cpp, "int main() {}"
    ).status is PreparationStatus.SUCCESS

    result = transport.run(*python, "")

    assert result.status is ExecutionStatus.TECHNICAL_ERROR

    assert driver.execute.call_count == 1

    transport.cleanup()


def test_release_failure_quarantines(driver, python):
    driver.execute.return_value = evidence()
    driver.release.side_effect = OSError("failed")

    transport = IsolateRuntimeTransport(driver=driver)

    assert transport.prepare(
        *python, "print(42)"
    ).status is PreparationStatus.SUCCESS

    with pytest.raises(RuntimeError):
        transport.cleanup()

    driver.quarantine.assert_called_once()


def test_cleanup_idempotent(driver, python):
    driver.execute.return_value = evidence()

    transport = IsolateRuntimeTransport(driver=driver)

    transport.prepare(*python, "print(42)")

    transport.cleanup()
    transport.cleanup()

    driver.release.assert_called_once()


def test_run_technical_error_stops_session(driver, python):
    driver.execute.side_effect = [
        evidence(),
        evidence(metadata=b"status:XX\n"),
    ]

    transport = IsolateRuntimeTransport(driver=driver)

    transport.prepare(*python, "print(42)")

    result = transport.run(*python, "")

    assert result.status is ExecutionStatus.TECHNICAL_ERROR

    result = transport.run(*python, "")

    assert result.status is ExecutionStatus.TECHNICAL_ERROR
    assert driver.execute.call_count == 2

    transport.cleanup()


def test_prepare_twice_rejected(driver, python):
    driver.execute.return_value = evidence()

    transport = IsolateRuntimeTransport(driver=driver)

    assert transport.prepare(
        *python, "print(42)"
    ).status is PreparationStatus.SUCCESS

    assert transport.prepare(
        *python, "print(43)"
    ).status is PreparationStatus.TECHNICAL_ERROR

    assert driver.execute.call_count == 1

    transport.cleanup()


def test_invalid_evidence_quarantines(driver, python):
    driver.execute.return_value = None

    transport = IsolateRuntimeTransport(driver=driver)

    assert transport.prepare(
        *python, "print(42)"
    ).status is PreparationStatus.TECHNICAL_ERROR

    driver.quarantine.assert_called_once()
