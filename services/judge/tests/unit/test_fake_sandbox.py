"""Lifecycle tests for a test-only synthetic sandbox."""

import pytest

from execution.models import (
    ExecutionResult,
    ExecutionStatus,
    PreparationResult,
    PreparationStatus,
)
from sandbox.interface import SandboxBackend
from fake_sandbox import FakeSandbox


def make_result(
    status=ExecutionStatus.SUCCESS,
    stdout="2\n",
):
    return ExecutionResult(
        status=status,
        stdout=stdout,
        runtime_ms=10,
        wall_time_ms=15,
        memory_kib=1024,
        output_truncated=False,
    )


def make_backend(run_results=(), prepare_result=None):
    if prepare_result is None:
        prepare_result = PreparationResult(PreparationStatus.SUCCESS)

    return FakeSandbox(
        prepare_result=prepare_result,
        run_results=run_results,
    )


def prepare(backend):
    return backend.prepare(
        language="cpp",
        source_code="Synthetic fixture only",
        resource_profile="cpp-v1",
    )


def test_implements_sandbox_interface():
    backend = make_backend()

    assert isinstance(backend, SandboxBackend)


def test_prepare_returns_configured_result():
    expected = PreparationResult(PreparationStatus.SUCCESS)
    backend = make_backend(prepare_result=expected)

    assert prepare(backend) is expected


def test_run_returns_configured_result():
    expected = make_result()
    backend = make_backend(run_results=[expected])

    prepare(backend)

    assert backend.run(input_data="1 1\n") is expected


def test_run_results_are_returned_in_order():
    first = make_result(stdout="2\n")
    second = make_result(stdout="4\n")

    backend = make_backend(
        run_results=[first, second],
    )

    prepare(backend)

    assert backend.run(input_data="1 1\n") is first
    assert backend.run(input_data="2 2\n") is second


def test_run_before_prepare_is_rejected():
    backend = make_backend()

    with pytest.raises(RuntimeError):
        backend.run(input_data="")


def test_prepare_twice_is_rejected():
    backend = make_backend()

    prepare(backend)

    with pytest.raises(RuntimeError):
        prepare(backend)


@pytest.mark.parametrize(
    "status",
    [
        PreparationStatus.COMPILE_ERROR,
        PreparationStatus.TECHNICAL_ERROR,
    ],
)
def test_failed_prepare_prevents_run(status):
    failure = PreparationResult(status=status)

    backend = make_backend(
        prepare_result=failure,
        run_results=[make_result()],
    )

    assert prepare(backend) is failure

    with pytest.raises(RuntimeError):
        backend.run(input_data="")


def test_exhausted_results_are_rejected():
    backend = make_backend(
        run_results=[make_result()],
    )

    prepare(backend)
    backend.run(input_data="")

    with pytest.raises(RuntimeError):
        backend.run(input_data="")


def test_cleanup_before_prepare():
    backend = make_backend()

    assert backend.cleanup() is None


def test_cleanup_after_prepare():
    backend = make_backend()

    prepare(backend)

    assert backend.cleanup() is None


def test_cleanup_is_idempotent():
    backend = make_backend()

    prepare(backend)

    assert backend.cleanup() is None
    assert backend.cleanup() is None


def test_run_after_cleanup_is_rejected():
    backend = make_backend(
        run_results=[make_result()],
    )

    prepare(backend)
    backend.cleanup()

    with pytest.raises(RuntimeError):
        backend.run(input_data="")


def test_prepare_after_cleanup_is_rejected():
    backend = make_backend()

    backend.cleanup()

    with pytest.raises(RuntimeError):
        prepare(backend)


def test_backend_instances_are_independent():
    first = make_backend(
        run_results=[make_result(stdout="1")],
    )

    second = make_backend(
        run_results=[make_result(stdout="2")],
    )

    prepare(first)
    prepare(second)

    first.cleanup()

    assert second.run(input_data="").stdout == "2"


def test_cleanup_after_failed_prepare():
    backend = make_backend(
        prepare_result=PreparationResult(
            status=PreparationStatus.TECHNICAL_ERROR,
        ),
    )

    prepare(backend)

    assert backend.cleanup() is None


def test_run_before_prepare_has_specific_error():
    backend = make_backend()

    with pytest.raises(
        RuntimeError,
        match="requires PREPARED state",
    ):
        backend.run(input_data="")


def test_failed_prepare_cannot_be_retried():
    backend = make_backend(
        prepare_result=PreparationResult(
            status=PreparationStatus.TECHNICAL_ERROR,
        ),
    )

    prepare(backend)

    with pytest.raises(
        RuntimeError,
        match="requires NEW state",
    ):
        prepare(backend)


def test_technical_run_failure_prevents_further_runs():
    failure = make_result(
        status=ExecutionStatus.TECHNICAL_ERROR,
    )

    backend = make_backend(
        run_results=[failure, make_result()],
    )

    prepare(backend)

    assert backend.run(input_data="") is failure

    with pytest.raises(
        RuntimeError,
        match="requires PREPARED state",
    ):
        backend.run(input_data="")

    assert backend.cleanup() is None


@pytest.mark.parametrize(
    "status",
    [
        ExecutionStatus.TIME_LIMIT,
        ExecutionStatus.MEMORY_LIMIT,
        ExecutionStatus.OUTPUT_LIMIT,
        ExecutionStatus.RUNTIME_ERROR,
    ],
)
def test_submission_failure_does_not_abort_session(status):
    failure = make_result(status=status)
    success = make_result()

    backend = make_backend(
        run_results=[failure, success],
    )

    prepare(backend)

    assert backend.run(input_data="") is failure
    assert backend.run(input_data="") is success


def test_execution_result_cannot_be_preparation_result():
    with pytest.raises(TypeError):
        FakeSandbox(
            prepare_result=make_result(),
            run_results=[],
        )


@pytest.mark.parametrize(
    "invalid_result",
    [None, {}, "SUCCESS"],
)
def test_invalid_prepare_result_is_rejected(invalid_result):
    with pytest.raises(TypeError):
        FakeSandbox(
            prepare_result=invalid_result,
            run_results=[],
        )


@pytest.mark.parametrize(
    "invalid_result",
    [None, {}, "SUCCESS"],
)
def test_invalid_run_result_is_rejected(invalid_result):
    with pytest.raises(TypeError):
        make_backend(
            run_results=[invalid_result],
        )


def test_run_result_queue_is_independent_of_original_list():
    expected = make_result()
    results = [expected]

    backend = make_backend(run_results=results)

    results.clear()

    prepare(backend)

    assert backend.run(input_data="") is expected
