from decimal import Decimal, ROUND_HALF_UP
from typing import Iterable, Sequence


def fmt_dec2(value: Decimal) -> str:
    return str(value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def metric_mae(pairs: Sequence[tuple[str | int | float | Decimal, str | int | float | Decimal]]) -> str | None:
    if not pairs:
        return None
    total = sum(abs(Decimal(str(pred)) - Decimal(str(gt))) for pred, gt in pairs)
    return fmt_dec2(total / Decimal(len(pairs)))


def stability_status(scores: Sequence[str | int | float | Decimal | None]) -> str:
    if len(scores) != 5 or any(s is None for s in scores):
        return "INCOMPLETE"
    vals = [Decimal(str(s)) for s in scores]
    spread = max(vals) - min(vals)
    return "PASS" if spread <= Decimal("0.50") else "FAIL"


def summarize_run_statuses(planned_count: int, runs: Iterable[dict]) -> dict[str, int]:
    run_list = list(runs)
    valid = sum(1 for r in run_list if r.get("status") == "VALID")
    invalid = sum(1 for r in run_list if r.get("status") == "INVALID")
    technical_error = sum(1 for r in run_list if r.get("status") == "TECHNICAL_ERROR")
    missing = max(0, planned_count - len(run_list))
    return {
        "planned": planned_count,
        "valid": valid,
        "invalid": invalid,
        "technical_error": technical_error,
        "missing": missing,
    }
