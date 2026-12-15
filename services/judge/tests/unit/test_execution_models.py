"""Synthetic tests for internal execution result models."""

import pytest

from execution.models import ExecutionResult, ExecutionStatus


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


def test_successful_execution_result():
    result = make_result()

    assert result.status is ExecutionStatus.SUCCESS
    assert result.stdout == "2\n"
    assert result.runtime_ms == 10
    assert result.wall_time_ms == 15
    assert result.memory_kib == 1024
    assert result.output_truncated is False


@pytest.mark.parametrize(
    "status",
    [
        ExecutionStatus.SUCCESS,
        ExecutionStatus.TIME_LIMIT,
        ExecutionStatus.MEMORY_LIMIT,
        ExecutionStatus.OUTPUT_LIMIT,
        ExecutionStatus.RUNTIME_ERROR,
        ExecutionStatus.TECHNICAL_ERROR,
    ],
)
def test_supported_execution_statuses(status):
    result = make_result(status=status)
    assert result.status is status


@pytest.mark.parametrize(
    "field",
    ["runtime_ms", "wall_time_ms", "memory_kib"],
)
def test_missing_metrics_are_not_fabricated(field):
    result = make_result(**{field: None})
    assert getattr(result, field) is None


@pytest.mark.parametrize(
    "field",
    ["runtime_ms", "wall_time_ms", "memory_kib"],
)
def test_zero_metrics_are_preserved(field):
    result = make_result(**{field: 0})
    assert getattr(result, field) == 0


@pytest.mark.parametrize(
    "field",
    ["runtime_ms", "wall_time_ms", "memory_kib"],
)
@pytest.mark.parametrize(
    "value",
    [-1, -100],
)
def test_negative_metrics_are_rejected(field, value):
    with pytest.raises(ValueError):
        make_result(**{field: value})


@pytest.mark.parametrize(
    "field",
    ["runtime_ms", "wall_time_ms", "memory_kib"],
)
@pytest.mark.parametrize(
    "value",
    [True, False, 1.5, "10"],
)
def test_invalid_metric_types_are_rejected(field, value):
    with pytest.raises(TypeError):
        make_result(**{field: value})


@pytest.mark.parametrize(
    "value",
    [None, 123, b"2"],
)
def test_invalid_stdout_is_rejected(value):
    with pytest.raises(TypeError):
        make_result(stdout=value)


@pytest.mark.parametrize(
    "value",
    [None, 0, 1, "false"],
)
def test_invalid_truncation_flag_is_rejected(value):
    with pytest.raises(TypeError):
        make_result(output_truncated=value)


@pytest.mark.parametrize(
    "value",
    [None, "SUCCESS", "UNKNOWN", 1],
)
def test_invalid_status_is_rejected(value):
    with pytest.raises(TypeError):
        make_result(status=value)


def test_truncated_output_flag_is_preserved():
    result = make_result(
        status=ExecutionStatus.OUTPUT_LIMIT,
        output_truncated=True,
    )

    assert result.output_truncated is True


def test_technical_failure_can_have_missing_metrics():
    result = make_result(
        status=ExecutionStatus.TECHNICAL_ERROR,
        stdout="",
        runtime_ms=None,
        wall_time_ms=None,
        memory_kib=None,
    )

    assert result.status is ExecutionStatus.TECHNICAL_ERROR
    assert result.runtime_ms is None
    assert result.wall_time_ms is None
    assert result.memory_kib is None


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("status", ExecutionStatus.TIME_LIMIT),
        ("stdout", "changed"),
        ("runtime_ms", 999),
        ("wall_time_ms", 999),
        ("memory_kib", 999),
        ("output_truncated", True),
    ],
)
def test_execution_result_is_immutable(field, value):
    from dataclasses import FrozenInstanceError

    result = make_result()

    with pytest.raises(FrozenInstanceError):
        setattr(result, field, value)


def test_execution_result_uses_slots():
    result = make_result()

    assert not hasattr(result, "__dict__")


def test_zero_and_missing_metrics_remain_distinct():
    result = make_result(
        runtime_ms=0,
        wall_time_ms=None,
        memory_kib=0,
    )

    assert result.runtime_ms == 0
    assert result.wall_time_ms is None
    assert result.memory_kib == 0
