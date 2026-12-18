"""Synthetic tests for academic verdict aggregation."""

from decimal import Decimal

import pytest

from execution.verdict import TestVerdict as Verdict
from execution.aggregation import (
    OverallVerdict,
    aggregate_verdicts,
)


def aggregate(verdicts):
    return aggregate_verdicts(
        verdicts=verdicts,
        weights=[Decimal("1.00")] * len(verdicts),
    )


def test_all_ac():
    result = aggregate([Verdict.AC] * 3)

    assert result.overall_verdict is OverallVerdict.AC
    assert result.total_tests == 3
    assert result.passed_tests == 3
    assert result.passed_weight == Decimal("3.00")
    assert result.total_weight == Decimal("3.00")


def test_mixed_results():
    result = aggregate([
        Verdict.AC,
        Verdict.WA,
        Verdict.AC,
        Verdict.TLE,
        Verdict.AC,
    ])

    assert result.overall_verdict is OverallVerdict.WA
    assert result.total_tests == 5
    assert result.passed_tests == 3
    assert result.passed_weight == Decimal("3.00")
    assert result.total_weight == Decimal("5.00")


@pytest.mark.parametrize(
    ("verdict", "overall"),
    [
        (Verdict.WA, OverallVerdict.WA),
        (Verdict.TLE, OverallVerdict.TLE),
        (Verdict.MLE, OverallVerdict.MLE),
        (Verdict.RE, OverallVerdict.RE),
        (Verdict.OLE, OverallVerdict.OLE),
    ],
)
def test_first_failure_is_overall(verdict, overall):
    result = aggregate([
        Verdict.AC,
        verdict,
        Verdict.AC,
    ])

    assert result.overall_verdict is overall
    assert result.passed_tests == 2


def test_first_failure_not_most_severe():
    result = aggregate([
        Verdict.WA,
        Verdict.MLE,
        Verdict.TLE,
    ])

    assert result.overall_verdict is OverallVerdict.WA
    assert result.passed_tests == 0


def test_no_passed_tests():
    result = aggregate([
        Verdict.WA,
        Verdict.RE,
    ])

    assert result.passed_tests == 0
    assert result.passed_weight == Decimal("0.00")
    assert result.total_weight == Decimal("2.00")


def test_single_test():
    result = aggregate([Verdict.AC])

    assert result.total_tests == 1
    assert result.passed_tests == 1


def test_maximum_test_count():
    result = aggregate([Verdict.AC] * 30)

    assert result.total_tests == 30
    assert result.passed_weight == Decimal("30.00")


def test_empty_results_rejected():
    with pytest.raises(ValueError):
        aggregate([])


def test_too_many_results_rejected():
    with pytest.raises(ValueError):
        aggregate([Verdict.AC] * 31)


@pytest.mark.parametrize(
    "verdicts",
    [
        [Verdict.NOT_RUN],
        [Verdict.AC, Verdict.NOT_RUN],
        [Verdict.NOT_RUN, Verdict.WA],
    ],
)
def test_not_run_rejected_for_completed_execution(verdicts):
    with pytest.raises(ValueError):
        aggregate(verdicts)


@pytest.mark.parametrize(
    "invalid",
    ["AC", "CE", "TECHNICAL_ERROR", None, 1],
)
def test_invalid_verdict_rejected(invalid):
    with pytest.raises(TypeError):
        aggregate([invalid])


@pytest.mark.parametrize(
    "weights",
    [
        [],
        [Decimal("1.00"), Decimal("1.00")],
    ],
)
def test_weight_count_mismatch(weights):
    with pytest.raises(ValueError):
        aggregate_verdicts(
            verdicts=[Verdict.AC],
            weights=weights,
        )


@pytest.mark.parametrize(
    "weight",
    [
        Decimal("0.00"),
        Decimal("-1.00"),
        Decimal("0.50"),
        Decimal("2.00"),
        Decimal("NaN"),
        Decimal("Infinity"),
    ],
)
def test_unsupported_rc1_weight_rejected(weight):
    with pytest.raises(ValueError):
        aggregate_verdicts(
            verdicts=[Verdict.AC],
            weights=[weight],
        )


@pytest.mark.parametrize(
    "weight",
    [1, 1.0, "1.00", None, True],
)
def test_invalid_weight_type_rejected(weight):
    with pytest.raises(TypeError):
        aggregate_verdicts(
            verdicts=[Verdict.AC],
            weights=[weight],
        )
