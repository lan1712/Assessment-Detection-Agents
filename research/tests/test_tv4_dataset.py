"""Review synthetic data as bytes only. Never compile, import or run a submission."""
import csv
import hashlib
import json
import subprocess
import sys
import tempfile
import unittest
from collections import Counter
from decimal import Decimal
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RESEARCH = ROOT / "research"
MANIFEST = RESEARCH / "datasets/manifests/synthetic_w23_manifest.json"
BUNDLE = RESEARCH / "results/synthetic/e2e_demo_bundle.json"
MOCK = ROOT / "services/ai-harness/tests/fixtures/scoring/validated.json"
PLAN = RESEARCH / "datasets/review/smoke_cases.json"


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def source_path(row):
    language = row["language"]
    extension = {"cpp": ".cpp", "python": ".py"}[language]
    return RESEARCH / "datasets/synthetic" / language / (row["sample_id"] + extension)


class DatasetReviewTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.manifest = read_json(MANIFEST)
        cls.samples = {r["sample_id"]: r for r in cls.manifest}
        cls.bundle = read_json(BUNDLE)

    def test_inventory_and_provenance(self):
        expected = {f"syn_{lang}_{i:02d}" for lang in ("cpp", "py") for i in range(1, 11)}
        self.assertEqual(set(self.samples), expected)
        self.assertEqual(len(self.manifest), len(expected))
        self.assertEqual(len({r["source_sha256"] for r in self.manifest}), len(expected))
        for row in self.manifest:
            with self.subTest(sample=row["sample_id"]):
                self.assertEqual(digest(source_path(row)), row["source_sha256"])
                self.assertEqual(row["similarity_mode"], "MOCK")
                for field in ("provenance", "permission_ref", "origin_label", "family_id"):
                    self.assertTrue(row[field].strip())

    def test_smoke_expectations_for_every_sample(self):
        plan = read_json(PLAN)
        self.assertEqual(self.bundle["smoke_plan_sha256"], digest(PLAN))
        self.assertEqual(plan["source_mode"], "MOCK")
        self.assertEqual(plan["scope"], "SMOKE_ONLY")
        self.assertEqual(plan["observed_verdict"], "NOT_RUN")
        fixed = {"binary_search_first": 1, "max_subarray_sum": 6, "palindrome_alnum": 1,
                 "count_ge_threshold": 3, "grid_min_path_sum": 7}
        mapped = {}
        for group in plan["groups"]:
            self.assertIn(group["mode"], {"stdin", "fixed_example"})
            self.assertEqual(group["expected_verdict"], "AC")
            self.assertEqual(len(group["cases"]), 7 if group["mode"] == "stdin" else 1)
            for case in group["cases"]:
                if group["mode"] == "stdin":
                    self.assertEqual(group["problem"], "count_primes")
                    n = int(case["stdin"])
                    self.assertIn(n, {0, 2, 3, 10, 11, 12, 100})
                    expected = sum(all(x % i for i in range(2, x)) for x in range(2, n))
                else:
                    expected = fixed[group["problem"]]
                self.assertEqual(case["stdout"], f"{expected}\n")
                self.assertEqual(bool(case["stdin"]), group["mode"] == "stdin")
            for sample in group["samples"]:
                self.assertNotIn(sample, mapped)
                mapped[sample] = group["problem"]
        self.assertEqual(set(mapped), set(self.samples))
        for item in self.bundle["demo_items"]:
            self.assertEqual(item["problem"], mapped[item["sample_id"]])
            self.assertEqual(item["expected_verdict"], "AC")
            self.assertEqual(item["observed_verdict"], "AC")

    def test_review_references_are_real_files(self):
        for name in ("rubric", "test_cases"):
            path = ROOT / "docs" / "bt01" / f"{name}.json"
            self.assertEqual(read_json(path)["problem_id"], "BT01")
            self.assertEqual(self.bundle["bt01_candidates"][name + "_sha256"], digest(path))
        self.assertEqual(self.bundle["bt01_candidates"]["status"], "VERIFIED")

    def test_consensus_handoff(self):
        path = RESEARCH / "ground_truth/consensus_57.csv"
        self.assertEqual(digest(path), self.bundle["consensus_sha256"])
        with path.open(encoding="utf-8", newline="") as stream:
            rows = list(csv.DictReader(stream))
        self.assertEqual(len(rows), 130)
        self.assertEqual(len({(r["sample_id"], r["criterion_key"]) for r in rows}), 130)
        self.assertEqual({r["sample_id"] for r in rows}, set(self.samples))
        for sample in self.samples:
            scores = [r for r in rows if r["sample_id"] == sample]
            self.assertEqual(sum(Decimal(r["max_score"]) for r in scores), 10)
            for row in scores:
                self.assertTrue(row["reason"].strip())
                self.assertTrue(0 <= Decimal(row["score"]) <= Decimal(row["max_score"]))
            for key in ("rubric_sha256", "test_set_sha256", "evidence_sha256"):
                self.assertRegex(self.samples[sample][key], r"^(?!0{64}$)[0-9a-f]{64}$")
        self.assertEqual(sum(Decimal(r["score"]) for r in rows), Decimal("179.75"))

    def test_demo_bindings_and_grounding(self):
        self.assertEqual(self.bundle["source_mode"], "MOCK")
        self.assertEqual(self.bundle["manifest_sha256"], digest(MANIFEST))
        self.assertEqual(self.bundle["manifest_total_samples"], len(self.manifest))
        items = self.bundle["demo_items"]
        self.assertEqual(self.bundle["demo_items_count"], len(items))
        self.assertCountEqual([item["sample_id"] for item in items],
                              [f"syn_{lang}_{i}" for lang in ("cpp", "py") for i in ("01", "02", "10")])
        for item in items:
            row = self.samples[item["sample_id"]]
            for key in ("language", "source_sha256", "risk_level"):
                self.assertEqual(item[key], row[key])
            self.assertNotIn("high_risk_pair_with", item)
            if row["risk_level"] != "HIGH":
                self.assertFalse(item.get("matched_lines"))
                continue
            lines = source_path(row).read_text(encoding="utf-8-sig").splitlines()
            self.assertEqual(len(lines), item["line_count"])
            self.assertTrue(item["matched_lines"])
            for span in item["matched_lines"]:
                start, end = span["from_line"], span["to_line"]
                self.assertTrue(1 <= start <= end <= len(lines))
                self.assertIn("dp[c] =", " ".join(lines[start-1:end]))

    def test_two_independent_slots_and_blank_ratings(self):
        def draft(name):
            with (RESEARCH / f"ground_truth/{name}_draft.csv").open(encoding="utf-8-sig", newline="") as f:
                return list(csv.DictReader(f))
        individual = draft("individual")
        consensus = draft("consensus")
        self.assertEqual(Counter(x["sample_id"] for x in individual),
                         Counter({sid: 2 for sid in self.samples}))
        self.assertCountEqual([x["sample_id"] for x in consensus], self.samples)
        for sid in self.samples:
            slots = [r["rater_id"] for r in individual if r["sample_id"] == sid]
            self.assertTrue(all(slots))
            self.assertEqual(len(set(slots)), 2)
        for row in individual + consensus:
            for field, value in row.items():
                if field not in ("sample_id", "rater_id"):
                    self.assertEqual(value, "")

    def test_mock_scores_and_student_feedback(self):
        records = read_json(MOCK)
        self.assertCountEqual([r["method"] for r in records], ["A", "B", "C", "OFFICIAL"])
        for row in records:
            self.assertEqual(row["source_mode"], "MOCK")
            output = row["output"]
            total = sum(Decimal(c["score"]) for c in output["criterion_scores"])
            self.assertEqual(total, Decimal(output["total_score"]))
            feedback = output["feedback_for_student"]
            self.assertTrue(feedback.strip())
            for token in ("```", "~~~", "expected_answer", "return left + right"):
                self.assertNotIn(token, feedback)

    def test_high_risk_viva_through_offline_harness(self):
        # Use the existing mock rubric and scripted style response. No Judge is called.
        for item in self.bundle["demo_items"]:
            if item["risk_level"] != "HIGH":
                continue
            with self.subTest(sample=item["sample_id"]), tempfile.TemporaryDirectory() as tmp:
                source = source_path(item).read_bytes().decode("utf-8")
                evidence = read_json(MOCK.with_name("input.json"))
                evidence["problem"] = "Print the minimum grid path sum moving right or down."
                evidence["source"] = source
                evidence["static"] = {"function_count": 1, "line_count": item["line_count"]}
                evidence["similarity"] = {"risk_level": "high", "matched_lines": item["matched_lines"]}
                sandbox = evidence["sandbox"]
                sandbox.update(source_sha256=item["source_sha256"], resource_profile=item["language"] + "-v1",
                               test_set_hash=digest(PLAN), total_count=1, passed_count=1,
                               verdict="AC", correctness_score="6.00")
                sandbox["test_results"] = [dict(sandbox["test_results"][0], test_case_id="mock-grid")]
                scripts = read_json(MOCK.with_name("scripts.json"))["C"]
                scripts[1]["candidate"]["feedback_for_student"] = "Clarify the role of each grid index."
                questions = [
                    {"question_type": "CODE_UNDERSTANDING",
                     "question": "Which two paths are compared at this update?",
                     "expected_answer": "The paths from above and from the left.",
                     "evidence_lines": item["matched_lines"]},
                    {"question_type": "BEHAVIOR_CHANGE",
                     "question": "What happens if the larger predecessor is selected?",
                     "expected_answer": "The update may discard the cheaper path.",
                     "evidence_lines": item["matched_lines"]},
                ]
                scripts.append({"status": "OK", "candidate": questions})
                folder = Path(tmp)
                for name, data in (("input", evidence), ("scripts", {"C": scripts})):
                    (folder / name).write_text(json.dumps(data), encoding="utf-8")
                result = subprocess.run(
                    [sys.executable, "-B", "-m", "src.assessment.score_mock", "C",
                     folder / "input", folder / "scripts", ROOT / "contracts/ai-harness/schemas",
                     "--repair-limit", "0"],
                    cwd=ROOT / "services/ai-harness", capture_output=True, text=True, timeout=30)
                self.assertEqual(result.returncode, 0, result.stderr)
                output = json.loads(result.stdout)["output"]
                self.assertEqual(output["viva_questions"], questions)
                self.assertEqual(output["total_score"], "9.00")
                for question in questions:
                    self.assertNotIn(question["expected_answer"], output["feedback_for_student"])
