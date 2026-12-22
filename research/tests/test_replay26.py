import json
import unittest

from research.src.reporting.replay26 import index_rows, summarize


class ReplayTests(unittest.TestCase):
    def test_duplicate_cannot_replace_missing(self):
        with self.assertRaises(ValueError):
            index_rows([{"sample_id": "x"}] * 20)

    def test_metrics_and_no_per_sample_output(self):
        scores = {"private": {n: (n, 1) for n in range(1, 6)}}
        report = summarize(scores, {"private": (4, 2)})
        self.assertEqual(report["mae_vs_ai_reference"], "1.40")
        self.assertEqual(report["mae_without_correctness"], "1.20")
        self.assertEqual(report["stability"]["FAIL"], 1)
        self.assertNotIn("private", json.dumps(report))

    def test_missing_replicate_stops_report(self):
        with self.assertRaises(ValueError):
            summarize({"x": {1: (5, 2)}}, {"x": (4, 2)})

    def test_reject_ground_truth_label(self):
        from research.src.reporting.replay26 import reference_targets
        with self.assertRaises(ValueError):
            reference_targets({}, {"kind": "AI_REFERENCE_ONLY",
                                   "independent_ground_truth": True})
