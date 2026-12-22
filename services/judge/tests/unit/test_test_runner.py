import hashlib

from unittest.mock import MagicMock
from uuid import uuid4

import pytest

from execution.models import (
    ExecutionResult,
    ExecutionStatus,
    PreparationResult,
    PreparationStatus,
)

from execution.verdict import JudgeTechnicalError
from execution.test_runner import TestRunner
from api.integration import RequestValidationError


def request():
    source = "print(input())"

    return {
        "schema_version": "1.1",
        "job_id": str(uuid4()),
        "generation": 1,
        "fencing_token": "1",
        "submission_id": str(uuid4()),
        "source_sha256": hashlib.sha256(
            source.encode()
        ).hexdigest(),
        "test_set_hash": "a" * 64,
        "language": "python",
        "source_code": source,
        "resource_profile": "python-v1",
        "deployment_epoch": str(uuid4()),
        "test_cases": [
            {
                "test_case_id": str(uuid4()),
                "input": value,
                "expected_output": value,
                "weight": "1.00",
            }
            for value in ("1", "2", "3")
        ],
    }


def result(
    status=ExecutionStatus.SUCCESS,
    stdout="1",
    truncated=False,
):
    return ExecutionResult(
        status=status,
        stdout=stdout,
        runtime_ms=10,
        wall_time_ms=12,
        memory_kib=2048,
        output_truncated=truncated,
    )


@pytest.fixture
def runtime():
    backend = MagicMock()

    backend.prepare.return_value = PreparationResult(
        PreparationStatus.SUCCESS
    )

    backend.run.side_effect = [
        result(stdout=value)
        for value in ("1", "2", "3")
    ]

    factory = MagicMock(return_value=backend)

    runner = TestRunner(
        backend_factory=factory,
        judge_version="test-fixture",
        compiler_versions={
            "cpp": "test-fixture-cpp",
            "python": "test-fixture-python",
        },
        isolate_version="test-fixture-isolate",
    )

    return runner, backend, factory


def test_all_ac(runtime):
    runner, backend, factory = runtime

    req = request()

    response = runner.judge(req)
    data = response["data"]

    assert response["success"] is True
    assert data["overall_verdict"] == "AC"
    assert data["compilation_status"] == "SUCCESS"
    assert data["passed_tests"] == 3
    assert data["total_tests"] == 3
    assert data["passed_weight"] == "3.00"
    assert data["total_weight"] == "3.00"

    factory.assert_called_once_with()

    backend.prepare.assert_called_once_with(
        language="python",
        source_code=req["source_code"],
        resource_profile="python-v1",
    )

    assert backend.run.call_count == 3

    backend.cleanup.assert_called_once()


def test_identity_and_order(runtime):
    runner, backend, _ = runtime

    req = request()

    data = runner.judge(req)["data"]

    for key in (
        "schema_version",
        "job_id",
        "generation",
        "fencing_token",
        "submission_id",
        "source_sha256",
        "test_set_hash",
        "resource_profile",
        "deployment_epoch",
    ):
        assert data[key] == req[key]

    assert [
        item["test_case_id"]
        for item in data["test_results"]
    ] == [
        item["test_case_id"]
        for item in req["test_cases"]
    ]

    assert [
        call.kwargs["input_data"]
        for call in backend.run.call_args_list
    ] == ["1", "2", "3"]


@pytest.mark.parametrize("status,verdict", [
    (ExecutionStatus.SUCCESS, "WA"),
    (ExecutionStatus.TIME_LIMIT, "TLE"),
    (ExecutionStatus.MEMORY_LIMIT, "MLE"),
    (ExecutionStatus.RUNTIME_ERROR, "RE"),
    (ExecutionStatus.OUTPUT_LIMIT, "OLE"),
])
def test_failure_verdict(runtime, status, verdict):
    runner, backend, _ = runtime

    backend.run.side_effect = [
        result(
            status=status,
            stdout="wrong",
            truncated=(
                status is ExecutionStatus.OUTPUT_LIMIT
            ),
        ),
        result(stdout="2"),
        result(stdout="3"),
    ]

    data = runner.judge(request())["data"]

    assert data["overall_verdict"] == verdict
    assert data["passed_tests"] == 2
    assert data["passed_weight"] == "2.00"

    assert [
        item["verdict"]
        for item in data["test_results"]
    ] == [verdict, "AC", "AC"]

    backend.cleanup.assert_called_once()


def test_first_failure_in_frozen_order(runtime):
    runner, backend, _ = runtime

    backend.run.side_effect = [
        result(stdout="1"),
        result(status=ExecutionStatus.MEMORY_LIMIT),
        result(status=ExecutionStatus.TIME_LIMIT),
    ]

    data = runner.judge(request())["data"]

    assert data["overall_verdict"] == "MLE"
    assert data["passed_tests"] == 1


def test_compile_error(runtime):
    runner, backend, _ = runtime

    backend.prepare.return_value = PreparationResult(
        PreparationStatus.COMPILE_ERROR
    )

    data = runner.judge(request())["data"]

    assert data["overall_verdict"] == "CE"
    assert data["compilation_status"] == "CE"
    assert data["passed_tests"] == 0
    assert data["passed_weight"] == "0.00"

    for item in data["test_results"]:
        assert item["verdict"] == "NOT_RUN"
        assert item["runtime_ms"] is None
        assert item["wall_time_ms"] is None
        assert item["memory_kib"] is None
        assert item["output_truncated"] is False

    backend.run.assert_not_called()
    backend.cleanup.assert_called_once()


def test_prepare_technical_failure(runtime):
    runner, backend, _ = runtime

    backend.prepare.return_value = PreparationResult(
        PreparationStatus.TECHNICAL_ERROR
    )

    with pytest.raises(JudgeTechnicalError):
        runner.judge(request())

    backend.run.assert_not_called()
    backend.cleanup.assert_called_once()


def test_execution_technical_failure(runtime):
    runner, backend, _ = runtime

    backend.run.side_effect = [
        result(stdout="1"),
        result(status=ExecutionStatus.TECHNICAL_ERROR),
        result(stdout="3"),
    ]

    with pytest.raises(JudgeTechnicalError):
        runner.judge(request())

    assert backend.run.call_count == 2

    backend.cleanup.assert_called_once()


def test_missing_metrics(runtime):
    runner, backend, _ = runtime

    backend.run.side_effect = [
        ExecutionResult(
            status=ExecutionStatus.SUCCESS,
            stdout="1",
            runtime_ms=None,
            wall_time_ms=12,
            memory_kib=2048,
        ),
    ]

    with pytest.raises(JudgeTechnicalError):
        runner.judge(request())

    backend.cleanup.assert_called_once()


def test_cleanup_failure_discards_success(runtime):
    runner, backend, _ = runtime

    backend.cleanup.side_effect = RuntimeError(
        "Cleanup failed"
    )

    with pytest.raises(JudgeTechnicalError):
        runner.judge(request())


def test_cleanup_failure_discards_ce(runtime):
    runner, backend, _ = runtime

    backend.prepare.return_value = PreparationResult(
        PreparationStatus.COMPILE_ERROR
    )

    backend.cleanup.side_effect = RuntimeError(
        "Cleanup failed"
    )

    with pytest.raises(JudgeTechnicalError):
        runner.judge(request())


def test_backend_exception(runtime):
    runner, backend, _ = runtime

    backend.run.side_effect = RuntimeError(
        "Internal failure"
    )

    with pytest.raises(JudgeTechnicalError):
        runner.judge(request())

    backend.cleanup.assert_called_once()


def test_invalid_prepare_result(runtime):
    runner, backend, _ = runtime

    backend.prepare.return_value = None

    with pytest.raises(JudgeTechnicalError):
        runner.judge(request())

    backend.cleanup.assert_called_once()


def test_invalid_execution_result(runtime):
    runner, backend, _ = runtime

    backend.run.side_effect = [None]

    with pytest.raises(JudgeTechnicalError):
        runner.judge(request())

    backend.cleanup.assert_called_once()


def test_source_hash_mismatch(runtime):
    runner, backend, factory = runtime

    req = request()
    req["source_sha256"] = "0" * 64

    with pytest.raises(RequestValidationError):
        runner.judge(req)

    factory.assert_not_called()


@pytest.mark.parametrize("field", [
    "input", "expected_output",
])
def test_utf8_byte_limit(runtime, field):
    runner, backend, factory = runtime

    req = request()
    req["test_cases"][2][field] = "a" * 65535 + "é"

    with pytest.raises(RequestValidationError):
        runner.judge(req)

    factory.assert_not_called()


def test_duplicate_test_id(runtime):
    runner, backend, factory = runtime

    req = request()

    req["test_cases"][1]["test_case_id"] = (
        req["test_cases"][0]["test_case_id"]
    )

    with pytest.raises(RequestValidationError):
        runner.judge(req)

    factory.assert_not_called()


def test_cpp_profile(runtime):
    runner, backend, _ = runtime

    req = request()

    req["language"] = "cpp"
    req["resource_profile"] = "cpp-v1"
    req["source_code"] = "int main() {}"

    req["source_sha256"] = hashlib.sha256(
        req["source_code"].encode()
    ).hexdigest()

    data = runner.judge(req)["data"]

    assert data["compiler_version"] == "test-fixture-cpp"
    assert data["resource_profile"] == "cpp-v1"

    backend.prepare.assert_called_once_with(
        language="cpp",
        source_code=req["source_code"],
        resource_profile="cpp-v1",
    )


def test_factory_failure(runtime):
    runner, _, factory = runtime

    factory.side_effect = RuntimeError(
        "Unavailable"
    )

    with pytest.raises(JudgeTechnicalError):
        runner.judge(request())


def test_no_concurrent_execution(runtime):
    runner, backend, factory = runtime

    assert runner._lock.acquire(blocking=False)

    try:
        with pytest.raises(JudgeTechnicalError):
            runner.judge(request())
    finally:
        runner._lock.release()

    factory.assert_not_called()


def test_cleanup_failure_blocks_reuse(runtime):
    runner, backend, factory = runtime

    backend.cleanup.side_effect = RuntimeError(
        "Cleanup failed"
    )

    with pytest.raises(JudgeTechnicalError):
        runner.judge(request())

    with pytest.raises(JudgeTechnicalError):
        runner.judge(request())

    factory.assert_called_once()
