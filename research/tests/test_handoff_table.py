import json
from pathlib import Path
import unittest

from research.src.reporting.handoff_table import summarize


def record(method):
    return {"sample_id": "smoke", "source_mode": "MOCK", "method": method,
            "repair_rounds": 0, "output": {"total_score": "7.50"}}


class HandoffTests(unittest.TestCase):
    def test_missing_and_invalid_have_no_score(self):
        rows = [record("A"), dict(record("C"), output={})]
        summary = summarize(rows, "smoke", lambda output: "total_score" in output)
        self.assertEqual(summary, [("A", "VALID", "7.50"), ("B", "MISSING", None),
                                   ("C", "INVALID", None)])

    def test_duplicate_rejected(self):
        with self.assertRaisesRegex(ValueError, "duplicate"):
            summarize([record("B"), record("B")], "smoke", lambda _: True)

    def test_mixed_sample_or_source_rejected(self):
        for change in ({"sample_id": "other"}, {"source_mode": "LIVE"}):
            with self.assertRaises(ValueError):
                summarize([dict(record("C"), **change)], "smoke", lambda _: True)

    def test_published_table_matches_synthetic_input(self):
        root = Path(__file__).resolve().parents[2]
        source = root / "services/ai-harness/tests/fixtures/scoring/validated.json"
        records = json.loads(source.read_text(encoding="utf-8"))
        rows = summarize(records, "tv3_sum_01", lambda output: "total_score" in output)
        report = root / "research/results/synthetic/W23_mock_handoff.md"
        lines = report.read_text(encoding="utf-8").splitlines()
        self.assertEqual([method for method, _, _ in rows], ["A", "B", "C"])
        for method, status, total in rows:
            self.assertEqual(status, "VALID")
            self.assertIn(f"| {method} | VALID | {total} |", lines)

    def test_official_does_not_replace_missing_c(self):
        rows = summarize([record("OFFICIAL")], "smoke", lambda _: True)
        self.assertEqual(rows[-1], ("C", "MISSING", None))
