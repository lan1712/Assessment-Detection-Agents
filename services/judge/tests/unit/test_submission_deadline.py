from unittest.mock import Mock, patch

import pytest

from execution.models import (
    PreparationResult,
    PreparationStatus,
    ExecutionResult,
    ExecutionStatus,
)
from execution.test_runner import TestRunner
from execution.verdict import JudgeTechnicalError


@pytest.mark.parametrize("language", ["cpp", "python"])
@pytest.mark.parametrize("phase", ["before", "prepare", "run", "cleanup", "factory", "boundary", "next_case", "cleanup_failure"])
def test_deadline(language, phase):
    backend = Mock()

    backend.prepare.return_value = PreparationResult(
        status=PreparationStatus.SUCCESS,
    )

    backend.run.return_value = ExecutionResult(
        status=ExecutionStatus.SUCCESS,
        stdout="42",
        runtime_ms=1,
        wall_time_ms=2,
        memory_kib=1024,
    )

    runner = TestRunner(
        backend_factory=lambda: backend,
        judge_version="test",
        compiler_versions={
            "cpp": "test",
            "python": "test",
        },
        isolate_version="test",
    )

    request = {
        "schema_version": "1.1",
        "job_id": "synthetic",
        "submission_id": "synthetic",
        "generation": 1,
        "fencing_token": "1",
        "deployment_epoch": "synthetic",
        "source_sha256": "0" * 64,
        "test_set_hash": "0" * 64,
        "language": language,
        "resource_profile": f"{language}-v1",
        "source_code": "synthetic",
        "test_cases": [{
            "test_case_id": "synthetic",
            "input": "",
            "expected_output": "42",
            "weight": "1.00",
        }],
    }

    budget = {
        "cpp": 85,
        "python": 58,
    }[language]

    if phase == "next_case":
        request["test_cases"].append({
            **request["test_cases"][0],
            "test_case_id": "synthetic-second",
        })

    if phase == "cleanup_failure":
        backend.cleanup.side_effect = RuntimeError(
            "synthetic cleanup failure"
        )

    clocks = {
        "before": [0, 10000],
        "prepare": [0, 0, 10000],
        "run": [0, 0, 0, 0, 10000],
        "cleanup": [0, 0, 0, 0, 0, 10000],
        "factory": [0, 10000],
        "boundary": [0, budget],
        "next_case": [0, 0, 0, 0, 0, 10000],
        "cleanup_failure": [0, 10000],
    }

    with (
        patch("execution.test_runner._validate_request"),
        patch(
            "execution.test_runner.monotonic",
            side_effect=clocks[phase],
        ),
    ):
        with pytest.raises(JudgeTechnicalError) as error:
            runner.judge(request)

    expected_message = (
        "Sandbox cleanup failed"
        if phase == "cleanup_failure"
        else "Submission deadline exceeded"
    )

    assert str(error.value) == expected_message
    assert error.value.retryable is False

    if phase == "cleanup_failure":
        assert runner.is_ready(lambda: True) is False
    backend.cleanup.assert_called_once()

    assert backend.prepare.call_count == (
        0 if phase in (
            "before", "factory", "boundary", "cleanup_failure"
        ) else 1
    )

    assert backend.run.call_count == (
        1 if phase in (
            "run", "cleanup", "next_case"
        ) else 0
    )
