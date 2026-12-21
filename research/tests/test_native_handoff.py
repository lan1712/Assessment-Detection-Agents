"""Synthetic records for validation only. Never invoke a compiler or Judge."""
import json
import tempfile
import unittest
from pathlib import Path
from uuid import uuid4

from research.src.reporting.native_handoff import (
    inventory, bind_requests, audit_results, read_json, write_report,
)


def request_batch():
    batch = {}
    for sid, spec in inventory().items():
        cases = [dict(case, test_case_id=str(uuid4())) for case in spec["cases"]]
        from hashlib import sha256
        wire = json.dumps(cases, sort_keys=True, separators=(",", ":")).encode()
        batch[sid] = dict(language=spec["language"], source_code=spec["source"],
                          source_sha256=spec["source_sha256"], test_cases=cases,
                          test_set_hash=sha256(wire).hexdigest())
    return batch


def record(sid, req):
    return dict(sample_id=sid, job_id=str(uuid4()), source_sha256=req["source_sha256"],
                test_set_hash=req["test_set_hash"], judge_version="native-mvp-smoke",
                isolate_version="2.7", time_utc="2026-12-21T10:00:00+00:00",
                overall_verdict="AC", passed_tests=len(req["test_cases"]),
                total_tests=len(req["test_cases"]),
                test_results=[dict(test_case_id=c["test_case_id"], verdict="AC")
                              for c in req["test_cases"]])


class NativeHandoffTest(unittest.TestCase):
    def setUp(self):
        self.batch = request_batch()
        self.rows = [record(k, v) for k, v in self.batch.items()]

    def audit(self):
        return audit_results(bind_requests(self.batch), map(json.dumps, self.rows))

    def test_complete_and_non_ac(self):
        self.rows.reverse()
        self.assertEqual(self.audit()["passed_cases"], 80)
        self.assertEqual(self.audit()["matched_samples"], 20)
        row = next(r for r in self.rows if r["total_tests"] == 7)
        row["test_results"][1]["verdict"] = "WA"
        row.update(overall_verdict="WA", passed_tests=6)
        result = self.audit()
        self.assertEqual(result["matched_samples"], 19)
        self.assertEqual(result["passed_cases"], 79)
        self.assertEqual(result["samples"][row["sample_id"]]["verdict"], "WA")

    def test_ce_and_incomplete_not_converted_to_zero(self):
        self.rows = self.rows[:1]
        row = self.rows[0]
        row.update(overall_verdict="CE", passed_tests=0)
        for case in row["test_results"]:
            case["verdict"] = "NOT_RUN"
        result = self.audit()
        self.assertEqual(len(result["missing"]), 19)
        self.assertEqual(result["executed_cases"], 0)
        self.assertEqual(len(result["samples"]), 1)

    def test_reject_wrong_identity_and_counts(self):
        for field, bad in (("job_id", self.rows[1]["job_id"]), ("source_sha256", "0"*64),
                           ("test_set_hash", "f"*64), ("sample_id", "unknown"),
                           ("judge_version", "mock"), ("passed_tests", 0),
                           ("total_tests", True), ("overall_verdict", "TLE")):
            with self.subTest(field=field):
                original = self.rows[0][field]
                self.rows[0][field] = bad
                with self.assertRaises(ValueError):
                    self.audit()
                self.rows[0][field] = original

    def test_duplicate_or_misordered(self):
        self.rows.append(dict(self.rows[0], job_id=str(uuid4())))
        with self.assertRaises(ValueError):
            self.audit()
        self.rows.pop()
        self.rows[0]["test_results"].reverse()
        with self.assertRaises(ValueError):
            self.audit()

    def test_reject_modified_inputs(self):
        req = next(iter(self.batch.values()))
        req["test_cases"][0]["input"] = "bad"
        with self.assertRaises(ValueError):
            bind_requests(self.batch)

    def test_invalid_lines(self):
        for bad in ('{"x":1,"x":2}', 'NaN', '{"partial":'):
            with self.assertRaises(ValueError):
                read_json(bad)

    def test_private_report_never_overwrites(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "summary.json"
            write_report(path, self.audit())
            body = path.read_text(encoding="utf-8")
            self.assertNotIn("source_code", body)
            self.assertNotIn("expected_output", body)
            with self.assertRaises(FileExistsError):
                write_report(path, self.audit())

    def test_cli_exit_codes_and_binding(self):
        from contextlib import redirect_stderr, redirect_stdout
        from hashlib import sha256
        from io import StringIO
        from unittest.mock import patch
        from research.src.reporting import native_handoff

        with tempfile.TemporaryDirectory() as tmp, redirect_stdout(StringIO()), redirect_stderr(StringIO()):
            inputs, results = Path(tmp) / "inputs.json", Path(tmp) / "results.jsonl"
            inputs.write_bytes(json.dumps(self.batch).encode())
            argv = ["native_handoff", str(inputs), str(results)]
            with patch("sys.argv", argv):
                with self.assertRaises(SystemExit) as error:
                    native_handoff.main()
                self.assertEqual(error.exception.code, 1)
                with patch.object(native_handoff, "PACK_HASH", sha256(inputs.read_bytes()).hexdigest()):
                    results.write_bytes(b"")
                    self.assertEqual(native_handoff.main(), 2)
                    results.write_bytes("\n".join(map(json.dumps, self.rows)).encode())
                    self.assertEqual(native_handoff.main(), 0)
                    self.rows[0]["test_results"][0]["verdict"] = "RE"
                    self.rows[0]["passed_tests"] -= 1
                    self.rows[0]["overall_verdict"] = "RE"
                    results.write_bytes("\n".join(map(json.dumps, self.rows)).encode())
                    self.assertEqual(native_handoff.main(), 3)
                    results.write_bytes(b'{"incomplete":')
                    with self.assertRaises(SystemExit) as error:
                        native_handoff.main()
                    self.assertEqual(error.exception.code, 1)
