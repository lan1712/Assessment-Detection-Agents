<<<<<<< HEAD
﻿import tempfile
import unittest
=======
﻿import unittest
>>>>>>> origin/main
from pathlib import Path

from research.src.metrics.offline_metrics import (
    metric_mae,
    stability_status,
    summarize_run_statuses,
)
from research.src.reporting.abc_mock_runner import (
    evaluate_method_mock,
    load_validated_abc_records,
    map_validated_fixture_records,
    render_abc_mock_markdown,
<<<<<<< HEAD
    save_abc_mock_chart,
=======
>>>>>>> origin/main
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

<<<<<<< HEAD
    def test_duplicate_replicate_order_invariant_mae_and_incomplete_stability(self):
        runs_order_1 = [
            {"sample_id": "syn_py_01", "replicate_no": 1, "method": "A", "source_mode": "MOCK", "status": "VALID", "score": "7.00"},
            {"sample_id": "syn_py_01", "replicate_no": 2, "method": "A", "source_mode": "MOCK", "status": "VALID", "score": "7.00"},
            {"sample_id": "syn_py_01", "replicate_no": 3, "method": "A", "source_mode": "MOCK", "status": "VALID", "score": "7.00"},
            {"sample_id": "syn_py_01", "replicate_no": 4, "method": "A", "source_mode": "MOCK", "status": "VALID", "score": "7.00"},
            {"sample_id": "syn_py_01", "replicate_no": 5, "method": "A", "source_mode": "MOCK", "status": "VALID", "score": "7.00"},
            {"sample_id": "syn_py_01", "replicate_no": 1, "method": "A", "source_mode": "MOCK", "status": "VALID", "score": "10.00"},
        ]
        runs_order_2 = list(reversed(runs_order_1))
        res_1 = evaluate_method_mock("A", planned_count=5, runs=runs_order_1, gt_by_sample={"syn_py_01": "7.00"})
        res_2 = evaluate_method_mock("A", planned_count=5, runs=runs_order_2, gt_by_sample={"syn_py_01": "7.00"})
        self.assertEqual(res_1["mae"], res_2["mae"])
        self.assertEqual(res_1["mae"], "0.00")
        self.assertEqual(res_1["stability"]["PASS"], 0)
        self.assertEqual(res_1["stability"]["INCOMPLETE"], 1)
        self.assertEqual(res_1["duplicate_replicates"], 1)

    def test_rejects_mismatched_method_and_non_mock_source_mode(self):
        with self.assertRaises(ValueError):
            evaluate_method_mock(
                "B",
                planned_count=1,
                runs=[{"sample_id": "syn_py_01", "replicate_no": 1, "method": "A", "source_mode": "MOCK", "status": "VALID", "score": "7.00"}],
            )
        with self.assertRaises(ValueError):
            evaluate_method_mock(
                "A",
                planned_count=1,
                runs=[{"sample_id": "syn_py_01", "replicate_no": 1, "method": "A", "source_mode": "LIVE", "status": "VALID", "score": "7.00"}],
            )

    def test_missing_method_on_chart_shows_pending_na_not_zero(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            out_path = Path(tmpdir) / "chart.png"
            generated = Path(save_abc_mock_chart({"A": 8.0, "B": None, "C": 7.5}, out_path))
            self.assertTrue(generated.exists())
            content = generated.read_text(encoding="utf-8")
            self.assertIn("PENDING / N/A", content)
=======
    def test_duplicate_replicate_not_counted_as_pass(self):
        # 5 dòng nhưng trùng replicate_no=1 cả 5 lần -> không phải 5 replicate độc lập -> INCOMPLETE
        dup_runs = [
            {"sample_id": "syn_py_01", "replicate_no": i, "status": "VALID", "score": "7.00"}
            for i in [1, 1, 1, 1, 1]
        ]
        res = evaluate_method_mock("A", planned_count=5, runs=dup_runs, gt_by_sample={"syn_py_01": "7.00"})
        self.assertEqual(res["stability"]["PASS"], 0)
        self.assertEqual(res["stability"]["INCOMPLETE"], 1)
>>>>>>> origin/main

    def test_invalid_run_excluded_from_valid_and_mae(self):
        runs = [
            {"sample_id": "syn_py_01", "replicate_no": 1, "status": "INVALID", "score": "8.00"},
            {"sample_id": "syn_py_01", "replicate_no": 2, "status": "VALID", "score": "7.00"},
        ]
        summary = summarize_run_statuses(planned_count=2, runs=runs)
        self.assertEqual(summary["valid"], 1)
        self.assertEqual(summary["invalid"], 1)

        res = evaluate_method_mock("B", planned_count=2, runs=runs, gt_by_sample={"syn_py_01": "7.00"})
        self.assertEqual(res["mae"], "0.00")
        self.assertEqual(res["mae_pairs_count"], 1)

        mapped_invalid = map_validated_fixture_records([
            {
                "sample_id": "tv3_sum_01",
                "method": "A",
                "source_mode": "MOCK",
                "repair_rounds": 0,
                "status": "INVALID",
                "error_code": "EVIDENCE_REFERENCE_INVALID",
                "output": {"criterion_scores": [{"criterion_key": "correctness", "score": "5.00"}], "total_score": "5.00"},
            }
        ])
        self.assertEqual(mapped_invalid[0]["status"], "INVALID")
        self.assertIsNone(mapped_invalid[0]["scores"])
        self.assertIsNone(mapped_invalid[0]["score"])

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
