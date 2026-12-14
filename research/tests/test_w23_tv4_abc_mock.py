import unittest
from pathlib import Path

from research.src.metrics.offline_metrics import (
    metric_mae,
    stability_status,
    summarize_run_statuses,
)
from research.src.reporting.abc_mock_runner import (
    evaluate_method_mock,
    load_validated_abc_records,
    render_abc_mock_markdown,
)


class W23Tv4AbcMockTest(unittest.TestCase):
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

    def test_load_validated_abc_fixture_and_render_mock(self):
        fixture_path = Path("services/ai-harness/tests/fixtures/scoring/validated.json")
        self.assertTrue(fixture_path.exists())

        mapped = load_validated_abc_records(fixture_path)
        methods = {item["method"]: item for item in mapped}
        self.assertEqual(set(methods.keys()), {"A", "B", "C"})
        self.assertEqual(methods["A"]["score"], "8.00")
        self.assertEqual(methods["B"]["score"], "7.00")
        self.assertEqual(methods["C"]["score"], "7.50")
        self.assertEqual(methods["A"]["viva_count"], 0)
        self.assertEqual(methods["A"]["source_mode"], "MOCK")

        reports = {
            m: evaluate_method_mock(m, planned_count=1, runs=[methods[m]], gt_by_sample=None)
            for m in ("A", "B", "C")
        }
        md = render_abc_mock_markdown(reports)
        self.assertIn("Source mode: MOCK", md)
        self.assertIn("| **Valid runs** | 1 | 1 | 1 |", md)
        self.assertIn("| **MAE (pairs)** | PENDING (0) | PENDING (0) | PENDING (0) |", md)


if __name__ == "__main__":
    unittest.main()
