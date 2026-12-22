import json
import tempfile
import unittest
from pathlib import Path

from research.src.reporting.abc_mock_runner import reproduce


class ReproduceTest(unittest.TestCase):
    def setUp(self):
        self.records = json.loads(Path("services/ai-harness/tests/fixtures/scoring/validated.json").read_bytes())
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.out = Path(folder.name) / "abc"

    def test_reproduce_and_protect_prior_report(self):
        reproduce(self.records, self.out)
        saved = Path("research/results/synthetic")
        for name in ("abc_smoke_mock_report.md", "abc_smoke_mock_chart.svg"):
            self.assertEqual((saved / name).read_bytes(), (self.out / name).read_bytes())
        with self.assertRaises(FileExistsError):
            reproduce(self.records, self.out)

    def test_no_partial_or_untrusted_report(self):
        a = next(row for row in self.records if row["method"] == "A")
        others = [row for row in self.records if row is not a]
        output = a["output"]
        criteria = output["criterion_scores"]
        for batch in (others, self.records + [a], others + [dict(a, source_mode="LIVE")],
                      others + [dict(a, status="INVALID")], others + [dict(a, output={})],
                      others + [dict(a, output=dict(output, total_score="9.99"))],
                      others + [dict(a, output=dict(output, criterion_scores=criteria + criteria))]):
            with self.assertRaises(ValueError):
                reproduce(batch, self.out)
            self.assertFalse(self.out.exists())
