"""Internal aggregation of completed academic test results."""

from collections.abc import Sequence
from dataclasses import dataclass
from decimal import Decimal
from enum import Enum

from execution.verdict import TestVerdict


class OverallVerdict(str, Enum):
    """Submission-level academic verdicts."""

    AC = "AC"
    WA = "WA"
    TLE = "TLE"
    MLE = "MLE"
    RE = "RE"
    OLE = "OLE"
    CE = "CE"


@dataclass(frozen=True, slots=True)
class AggregatedResult:
    """Academic summary without rubric scoring."""

    overall_verdict: OverallVerdict
    total_tests: int
    passed_tests: int
    passed_weight: Decimal
    total_weight: Decimal


def aggregate_verdicts(
    *,
    verdicts: Sequence[TestVerdict],
    weights: Sequence[Decimal],
) -> AggregatedResult:
    """Aggregate completed results in frozen test order."""

    verdicts = tuple(verdicts)
    weights = tuple(weights)

    total_tests = len(verdicts)

    if not 1 <= total_tests <= 30:
        raise ValueError(
            "Test count must be between 1 and 30"
        )

    if len(weights) != total_tests:
        raise ValueError(
            "Weight count must match test count"
        )

    for verdict in verdicts:
        if not isinstance(verdict, TestVerdict):
            raise TypeError(
                "Invalid test verdict"
            )

        if verdict is TestVerdict.NOT_RUN:
            raise ValueError(
                "Completed execution cannot contain NOT_RUN"
            )

    for weight in weights:
        if not isinstance(weight, Decimal):
            raise TypeError(
                "Weight must be a Decimal"
            )

        if (
            not weight.is_finite()
            or weight != Decimal("1.00")
        ):
            raise ValueError(
                "Unsupported RC1 test weight"
            )

    overall = OverallVerdict.AC

    for verdict in verdicts:
        if verdict is not TestVerdict.AC:
            overall = OverallVerdict(verdict.value)
            break

    passed_tests = sum(
        verdict is TestVerdict.AC
        for verdict in verdicts
    )

    passed_weight = sum(
        (
            weight
            for verdict, weight in zip(
                verdicts,
                weights,
                strict=True,
            )
            if verdict is TestVerdict.AC
        ),
        Decimal("0.00"),
    )

    total_weight = sum(
        weights,
        Decimal("0.00"),
    )

    return AggregatedResult(
        overall_verdict=overall,
        total_tests=total_tests,
        passed_tests=passed_tests,
        passed_weight=passed_weight,
        total_weight=total_weight,
    )
