"""Synthetic unit tests for output comparison.

No submission execution or sandbox invocation.
"""

import pytest

from execution.comparator import outputs_match


@pytest.mark.parametrize(
    ("actual", "expected"),
    [
        ("2\n", "2\n"),
        ("2\n", "2"),
        ("  2  \n", "2"),
        ("1\r\n2\r\n", "1\n2\n"),
        ("", ""),
        (" \n\t", ""),
    ],
)
def test_matching_outputs(actual, expected):
    assert outputs_match(actual, expected) is True


@pytest.mark.parametrize(
    ("actual", "expected"),
    [
        ("3\n", "2\n"),
        ("Enter number: 2\n", "2\n"),
        ("", "2\n"),
        ("2\n", ""),
        ("1  2\n", "1 2\n"),
        ("Hello\n", "hello\n"),
        ("1\n\n2\n", "1\n2\n"),
        ("2\n3\n", "2\n"),
    ],
)
def test_different_outputs(actual, expected):
    assert outputs_match(actual, expected) is False


@pytest.mark.parametrize(
    ("actual", "expected"),
    [
        (None, "2"),
        ("2", None),
        (2, "2"),
        ("2", 2),
    ],
)
def test_invalid_output_types(actual, expected):
    with pytest.raises(TypeError):
        outputs_match(actual, expected)


def test_truncated_output_never_matches():
    assert outputs_match(
        "2\n",
        "2\n",
        output_truncated=True,
    ) is False


def test_non_truncated_output_can_match():
    assert outputs_match(
        "2\n",
        "2\n",
        output_truncated=False,
    ) is True


@pytest.mark.parametrize(
    ("actual", "expected"),
    [
        ("1.0001", "1.0000"),
        ("1\t2", "1 2"),
        ("1\r2", "1\n2"),
        ("1 \n2", "1\n2"),
    ],
)
def test_no_internal_normalization_or_tolerance(actual, expected):
    assert outputs_match(actual, expected) is False


@pytest.mark.parametrize(
    "invalid_flag",
    [None, 0, 1, "false", "true"],
)
def test_invalid_truncation_flag(invalid_flag):
    with pytest.raises(TypeError):
        outputs_match(
            "2",
            "2",
            output_truncated=invalid_flag,
        )


def test_empty_truncated_output_never_matches():
    assert outputs_match(
        "",
        "",
        output_truncated=True,
    ) is False
