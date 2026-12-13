"""Synthetic tests for sandbox preparation results."""

from dataclasses import FrozenInstanceError

import pytest

from execution.models import (
    PreparationResult,
    PreparationStatus,
)


@pytest.mark.parametrize(
    "status",
    list(PreparationStatus),
)
def test_valid_preparation_status(status):
    result = PreparationResult(status=status)

    assert result.status is status


@pytest.mark.parametrize(
    "status",
    ["SUCCESS", "CE", None, 1, True],
)
def test_invalid_preparation_status(status):
    with pytest.raises(TypeError):
        PreparationResult(status=status)


def test_preparation_result_is_immutable():
    result = PreparationResult(
        status=PreparationStatus.SUCCESS,
    )

    with pytest.raises(FrozenInstanceError):
        result.status = PreparationStatus.COMPILE_ERROR


def test_preparation_result_has_no_dict():
    result = PreparationResult(
        status=PreparationStatus.SUCCESS,
    )

    assert not hasattr(result, "__dict__")


def test_compile_error_is_distinct_from_technical_error():
    assert (
        PreparationStatus.COMPILE_ERROR
        is not PreparationStatus.TECHNICAL_ERROR
    )
