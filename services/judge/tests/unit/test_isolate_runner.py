from unittest.mock import Mock

import pytest

from execution.models import (
    ExecutionResult,
    ExecutionStatus,
    PreparationResult,
    PreparationStatus,
)
from sandbox.interface import SandboxBackend
from sandbox.isolate_runner import (
    IsolateSandboxRunner,
    RunnerState,
    RuntimeTransport,
)
from sandbox.language_adapters import get_language_adapter
from sandbox.resource_profiles import get_resource_profile


def execution_result(status=ExecutionStatus.SUCCESS):
    return ExecutionResult(
        status=status,
        stdout="",
        runtime_ms=1,
        wall_time_ms=2,
        memory_kib=1024,
    )


@pytest.fixture
def transport():
    transport = Mock(spec=RuntimeTransport)

    transport.prepare.return_value = PreparationResult(
        PreparationStatus.SUCCESS
    )

    transport.run.return_value = execution_result()

    return transport


@pytest.fixture
def runner(transport):
    return IsolateSandboxRunner(transport=transport)


def prepare(runner):
    return runner.prepare(
        language="cpp",
        source_code="int main() { return 0; }",
        resource_profile="cpp-v1",
    )


def test_implements_sandbox_backend(runner):
    assert isinstance(runner, SandboxBackend)
    assert runner.state is RunnerState.NEW


def test_transport_is_required():
    with pytest.raises(TypeError):
        IsolateSandboxRunner()


def test_none_transport_is_rejected():
    with pytest.raises(TypeError):
        IsolateSandboxRunner(transport=None)


@pytest.mark.parametrize(
    "language,profile",
    [
        ("cpp", "cpp-v1"),
        ("python", "python-v1"),
    ],
)
def test_prepare_delegates_fixed_configuration(
    runner, transport, language, profile
):
    result = runner.prepare(
        language=language,
        source_code="synthetic source",
        resource_profile=profile,
    )

    assert result.status is PreparationStatus.SUCCESS
    assert runner.state is RunnerState.PREPARED

    transport.prepare.assert_called_once_with(
        adapter=get_language_adapter(language),
        profile=get_resource_profile(language, profile),
        source_code="synthetic source",
    )


def test_run_before_prepare_is_rejected(runner, transport):
    with pytest.raises(RuntimeError):
        runner.run(input_data="")

    transport.run.assert_not_called()


def test_prepare_cannot_be_repeated(runner, transport):
    prepare(runner)

    with pytest.raises(RuntimeError):
        prepare(runner)

    assert transport.prepare.call_count == 1


def test_run_delegates_fixed_configuration(runner, transport):
    prepare(runner)

    result = runner.run(input_data="42\n")

    assert result.status is ExecutionStatus.SUCCESS

    transport.run.assert_called_once_with(
        adapter=get_language_adapter("cpp"),
        profile=get_resource_profile("cpp", "cpp-v1"),
        input_data="42\n",
    )


def test_multiple_test_cases(runner, transport):
    prepare(runner)

    runner.run(input_data="1")
    runner.run(input_data="2")

    assert transport.run.call_count == 2
    assert runner.state is RunnerState.PREPARED


@pytest.mark.parametrize(
    "status",
    [
        PreparationStatus.COMPILE_ERROR,
        PreparationStatus.TECHNICAL_ERROR,
    ],
)
def test_failed_preparation_blocks_execution(
    runner, transport, status
):
    transport.prepare.return_value = PreparationResult(status)

    assert prepare(runner).status is status
    assert runner.state is RunnerState.FAILED

    with pytest.raises(RuntimeError):
        runner.run(input_data="")

    transport.run.assert_not_called()


@pytest.mark.parametrize(
    "language,profile,source",
    [
        ("java", "java-v1", "source"),
        ("cpp", "python-v1", "source"),
        ("cpp", "cpp-v1", "x" * 262145),
        ("cpp", "cpp-v1", "é" * 131073),
        ("cpp", "cpp-v1", None),
        ("cpp", "cpp-v1", "\ud800"),
    ],
)
def test_invalid_preparation_never_reaches_transport(
    runner, transport, language, profile, source
):
    with pytest.raises(ValueError):
        runner.prepare(
            language=language,
            source_code=source,
            resource_profile=profile,
        )

    transport.prepare.assert_not_called()


def test_prepare_transport_failure(runner, transport):
    transport.prepare.side_effect = OSError(
        "synthetic failure"
    )

    result = prepare(runner)

    assert result.status is PreparationStatus.TECHNICAL_ERROR
    assert runner.state is RunnerState.FAILED


def test_invalid_prepare_result(runner, transport):
    transport.prepare.return_value = None

    result = prepare(runner)

    assert result.status is PreparationStatus.TECHNICAL_ERROR
    assert runner.state is RunnerState.FAILED


def test_run_transport_failure(runner, transport):
    prepare(runner)

    transport.run.side_effect = OSError(
        "synthetic failure"
    )

    result = runner.run(input_data="")

    assert result.status is ExecutionStatus.TECHNICAL_ERROR
    assert runner.state is RunnerState.FAILED


def test_invalid_run_result(runner, transport):
    prepare(runner)

    transport.run.return_value = None

    result = runner.run(input_data="")

    assert result.status is ExecutionStatus.TECHNICAL_ERROR
    assert runner.state is RunnerState.FAILED


def test_technical_result_blocks_further_runs(
    runner, transport
):
    prepare(runner)

    transport.run.return_value = ExecutionResult(
        status=ExecutionStatus.TECHNICAL_ERROR,
        stdout="",
        runtime_ms=None,
        wall_time_ms=None,
        memory_kib=None,
    )

    result = runner.run(input_data="")

    assert result.status is ExecutionStatus.TECHNICAL_ERROR
    assert runner.state is RunnerState.FAILED

    with pytest.raises(RuntimeError):
        runner.run(input_data="")

    assert transport.run.call_count == 1


@pytest.mark.parametrize(
    "status",
    [
        ExecutionStatus.TIME_LIMIT,
        ExecutionStatus.MEMORY_LIMIT,
        ExecutionStatus.RUNTIME_ERROR,
        ExecutionStatus.OUTPUT_LIMIT,
    ],
)
def test_submission_failure_does_not_close_session(
    runner, transport, status
):
    prepare(runner)

    transport.run.return_value = ExecutionResult(
        status=status,
        stdout="",
        runtime_ms=1,
        wall_time_ms=2,
        memory_kib=1024,
        output_truncated=(
            status is ExecutionStatus.OUTPUT_LIMIT
        ),
    )

    result = runner.run(input_data="")

    assert result.status is status
    assert runner.state is RunnerState.PREPARED


@pytest.mark.parametrize(
    "input_data",
    [
        None,
        b"bytes",
        "x" * 65537,
        "é" * 32769,
        "\ud800",
    ],
)
def test_invalid_input_blocks_transport(
    runner, transport, input_data
):
    prepare(runner)

    with pytest.raises(ValueError):
        runner.run(input_data=input_data)

    transport.run.assert_not_called()


def test_maximum_test_count(runner, transport):
    prepare(runner)

    for _ in range(30):
        runner.run(input_data="")

    with pytest.raises(RuntimeError):
        runner.run(input_data="")

    assert transport.run.call_count == 30


def test_cleanup_is_idempotent(runner, transport):
    prepare(runner)

    runner.cleanup()
    runner.cleanup()

    transport.cleanup.assert_called_once_with()

    assert runner.state is RunnerState.CLOSED


def test_cleanup_after_failed_prepare(runner, transport):
    transport.prepare.return_value = PreparationResult(
        PreparationStatus.COMPILE_ERROR
    )

    prepare(runner)
    runner.cleanup()

    transport.cleanup.assert_called_once_with()
    assert runner.state is RunnerState.CLOSED


def test_cleanup_failure_quarantines_runner(
    runner, transport
):
    prepare(runner)

    transport.cleanup.side_effect = OSError(
        "synthetic cleanup failure"
    )

    with pytest.raises(RuntimeError):
        runner.cleanup()

    assert runner.state is RunnerState.QUARANTINED

    with pytest.raises(RuntimeError):
        runner.run(input_data="")

    with pytest.raises(RuntimeError):
        prepare(runner)

    with pytest.raises(RuntimeError):
        runner.cleanup()

    transport.cleanup.assert_called_once_with()


def test_closed_runner_cannot_be_reused(runner):
    runner.cleanup()

    with pytest.raises(RuntimeError):
        prepare(runner)

    with pytest.raises(RuntimeError):
        runner.run(input_data="")
