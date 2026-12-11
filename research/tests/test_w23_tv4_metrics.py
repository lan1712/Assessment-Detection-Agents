import unittest
from decimal import Decimal, ROUND_HALF_UP


def fmt_dec2(value: Decimal) -> str:
    return str(value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def metric_mae(pairs):
    if not pairs:
        return None
    total = sum(abs(Decimal(pred) - Decimal(gt)) for pred, gt in pairs)
    return fmt_dec2(total / len(pairs))


def stability_status(scores):
    if len(scores) != 5 or any(s is None for s in scores):
        return "INCOMPLETE"
    vals = [Decimal(s) for s in scores]
    spread = max(vals) - min(vals)
    return "PASS" if spread <= Decimal("0.50") else "FAIL"


def summarize_run_statuses(planned_count: int, runs: list[dict]) -> dict:
    valid = sum(1 for r in runs if r.get("status") == "VALID")
    invalid = sum(1 for r in runs if r.get("status") == "INVALID")
    technical_error = sum(1 for r in runs if r.get("status") == "TECHNICAL_ERROR")
    missing = max(0, planned_count - len(runs))
    return {
        "planned": planned_count,
        "valid": valid,
        "invalid": invalid,
        "technical_error": technical_error,
        "missing": missing,
    }


class W23Tv4MetricsUnitTest(unittest.TestCase):
    def test_metric_mae_and_empty(self):
        self.assertEqual(metric_mae([("2.00", "3.00"), ("5.00", "3.00")]), "1.50")
        self.assertIsNone(metric_mae([]))

    def test_stability_pass_fail_incomplete(self):
        self.assertEqual(stability_status(["1.00", "1.10", "1.20", "1.30", "1.50"]), "PASS")
        self.assertEqual(stability_status(["1.00", "1.00", "1.00", "1.00", "1.51"]), "FAIL")
        self.assertEqual(stability_status(["1.00", "1.00", "1.00", "1.00"]), "INCOMPLETE")
        self.assertEqual(stability_status(["1.00", None, "1.00", "1.00", "1.00"]), "INCOMPLETE")

    def test_invalid_and_missing_not_counted_as_zero(self):
        runs = [
            {"run_key": "R1", "status": "VALID", "score": "8.00"},
            {"run_key": "R2", "status": "INVALID", "score": None},
            {"run_key": "R3", "status": "TECHNICAL_ERROR", "score": None},
        ]
        summary = summarize_run_statuses(planned_count=5, runs=runs)
        self.assertEqual(summary["planned"], 5)
        self.assertEqual(summary["valid"], 1)
        self.assertEqual(summary["invalid"], 1)
        self.assertEqual(summary["technical_error"], 1)
        self.assertEqual(summary["missing"], 2)


if __name__ == "__main__":
    unittest.main()
