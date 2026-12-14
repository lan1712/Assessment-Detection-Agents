import unittest
from research.src.metrics.offline_metrics import (
    metric_mae,
    stability_status,
    summarize_run_statuses,
)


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
