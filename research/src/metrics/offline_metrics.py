from decimal import Decimal, ROUND_HALF_UP
from typing import Iterable, Mapping, Sequence

VALID_STATUSES = {"VALID"}
EXPECTED_REPLICATES = (1, 2, 3, 4, 5)


def fmt_dec2(value: Decimal) -> str:
    return str(value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def metric_mae(pairs: Sequence[tuple[str | int | float | Decimal, str | int | float | Decimal]]) -> str | None:
    if not pairs:
        return None
    total = sum(abs(Decimal(str(pred)) - Decimal(str(gt))) for pred, gt in pairs)
    return fmt_dec2(total / Decimal(len(pairs)))


def stability_status(
    scores_or_replicates: Sequence[str | int | float | Decimal | None] | Mapping[int, str | int | float | Decimal | None],
) -> str:
    """
    Chỉ tính PASS/FAIL khi có đủ 5 replicate phân biệt (1..5) với giá trị hợp lệ (không None).
    Nếu truyền vào Mapping[replicate_no, score], bắt buộc đủ đủ các khóa 1..5 (không bị trùng hoặc thiếu).
    Nếu truyền vào Sequence, chỉ dùng khi đã được gom theo 5 replicate phân biệt; nếu thiếu hoặc có None -> INCOMPLETE.
    """
    if isinstance(scores_or_replicates, Mapping):
        for rep in EXPECTED_REPLICATES:
            if rep not in scores_or_replicates or scores_or_replicates[rep] is None:
                return "INCOMPLETE"
        vals = [Decimal(str(scores_or_replicates[rep])) for rep in EXPECTED_REPLICATES]
    else:
        items = list(scores_or_replicates)
        if len(items) != 5 or any(s is None for s in items):
            return "INCOMPLETE"
        vals = [Decimal(str(s)) for s in items]

    spread = max(vals) - min(vals)
    return "PASS" if spread <= Decimal("0.50") else "FAIL"


def summarize_run_statuses(planned_count: int, runs: Iterable[dict]) -> dict[str, int]:
    run_list = list(runs)
    valid = sum(1 for r in run_list if r.get("status") == "VALID" and r.get("score") is not None)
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
