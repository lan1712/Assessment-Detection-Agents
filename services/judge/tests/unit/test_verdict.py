"""Synthetic tests for per-test academic verdict classification."""

import pytest

from execution.models import ExecutionResult, ExecutionStatus
from execution.verdict import (
    TestVerdict as Verdict,
    JudgeTechnicalError,
    classify_execution,
)


def make_result(**overrides):
    values = {
        "status": ExecutionStatus.SUCCESS,
        "stdout": "2\n",
        "runtime_ms": 10,
        "wall_time_ms": 15,
        "memory_kib": 1024,
        "output_truncated": False,
    }
    values.update(overrides)
    return ExecutionResult(**values)


@pytest.mark.parametrize(
    ("actual", "expected"),
    [
        ("2\n", "2"),
        ("  2  \n", "2"),
        ("1\r\n2\r\n", "1\n2"),
        ("", ""),
        (" \n\t", ""),
    ],
)
def test_success_with_matching_output_is_ac(actual, expected):
    result = make_result(stdout=actual)

    assert classify_execution(
        result,
        expected_output=expected,
    ) is Verdict.AC


@pytest.mark.parametrize(
    ("actual", "expected"),
    [
        ("3", "2"),
        ("Enter number: 2", "2"),
        ("", "2"),
        ("2", ""),
        ("1  2", "1 2"),
    ],
)
def test_success_with_wrong_output_is_wa(actual, expected):
    result = make_result(stdout=actual)

    assert classify_execution(
        result,
        expected_output=expected,
    ) is Verdict.WA


@pytest.mark.parametrize(
    ("status", "expected_verdict"),
    [
        (ExecutionStatus.TIME_LIMIT, Verdict.TLE),
        (ExecutionStatus.MEMORY_LIMIT, Verdict.MLE),
        (ExecutionStatus.RUNTIME_ERROR, Verdict.RE),
        (ExecutionStatus.OUTPUT_LIMIT, Verdict.OLE),
    ],
)
def test_execution_failure_mapping(status, expected_verdict):
    result = make_result(status=status)

    assert classify_execution(
        result,
        expected_output="2\n",
    ) is expected_verdict


@pytest.mark.parametrize(
    ("status", "expected_verdict"),
    [
        (ExecutionStatus.TIME_LIMIT, Verdict.TLE),
        (ExecutionStatus.MEMORY_LIMIT, Verdict.MLE),
        (ExecutionStatus.RUNTIME_ERROR, Verdict.RE),
        (ExecutionStatus.OUTPUT_LIMIT, Verdict.OLE),
    ],
)
def test_execution_failure_is_not_wa(status, expected_verdict):
    result = make_result(
        status=status,
        stdout="incorrect output",
    )

    assert classify_execution(
        result,
        expected_output="2",
    ) is expected_verdict


def test_technical_error_is_not_academic_verdict():
    result = make_result(
        status=ExecutionStatus.TECHNICAL_ERROR,
    )

    with pytest.raises(JudgeTechnicalError):
        classify_execution(
            result,
            expected_output="2\n",
        )


@pytest.mark.parametrize(
    "field",
    ["runtime_ms", "wall_time_ms", "memory_kib"],
)
def test_missing_execution_metrics_fail_closed(field):
    result = make_result(**{field: None})

    with pytest.raises(JudgeTechnicalError):
        classify_execution(
            result,
            expected_output="2\n",
        )


def test_missing_all_metrics_fail_closed():
    result = make_result(
        runtime_ms=None,
        wall_time_ms=None,
        memory_kib=None,
    )

    with pytest.raises(JudgeTechnicalError):
        classify_execution(
            result,
            expected_output="2\n",
        )


def test_zero_metrics_are_valid():
    result = make_result(
        runtime_ms=0,
        wall_time_ms=0,
        memory_kib=0,
    )

    assert classify_execution(
        result,
        expected_output="2\n",
    ) is Verdict.AC


def test_truncated_success_cannot_be_ac():
    result = make_result(
        output_truncated=True,
    )

    with pytest.raises(JudgeTechnicalError):
        classify_execution(
            result,
            expected_output="2\n",
        )


def test_confirmed_output_limit_is_ole():
    result = make_result(
        status=ExecutionStatus.OUTPUT_LIMIT,
        output_truncated=True,
    )

    assert classify_execution(
        result,
        expected_output="2\n",
    ) is Verdict.OLE


@pytest.mark.parametrize(
    "status",
    [
        ExecutionStatus.TIME_LIMIT,
        ExecutionStatus.MEMORY_LIMIT,
        ExecutionStatus.RUNTIME_ERROR,
    ],
)
def test_ambiguous_truncated_failure_is_technical(status):
    result = make_result(
        status=status,
        output_truncated=True,
    )

    with pytest.raises(JudgeTechnicalError):
        classify_execution(
            result,
            expected_output="2\n",
        )


@pytest.mark.parametrize(
    "invalid_result",
    [None, {}, "SUCCESS"],
)
def test_invalid_execution_result_is_rejected(invalid_result):
    with pytest.raises(TypeError):
        classify_execution(
            invalid_result,
            expected_output="2\n",
        )


@pytest.mark.parametrize(
    "invalid_expected",
    [None, 2, b"2"],
)
def test_invalid_expected_output_is_rejected(invalid_expected):
    with pytest.raises(TypeError):
        classify_execution(
            make_result(),
            expected_output=invalid_expected,
        )
