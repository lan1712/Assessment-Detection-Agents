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
