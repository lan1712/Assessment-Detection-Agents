import json
import os
from pathlib import Path

import pytest

from src.assessment.score_mock import score_run
from src.providers.mock_provider import MockProvider


@pytest.fixture
def case():
    root = Path(__file__).resolve().parents[1] / "fixtures" / "scoring"
    evidence = json.loads((root / "input.json").read_text())
    scripts = json.loads((root / "scripts.json").read_text())
    return evidence, scripts


def run(case, method):
    evidence, scripts = case
    path = os.environ.get("TV3_SCHEMA_DIR")
    if not path:
        pytest.skip("Private schema pack required; set TV3_SCHEMA_DIR")
    return score_run(method, evidence, MockProvider(scripts[method]), Path(path))


@pytest.mark.parametrize("method,total", [("A", "8.00"), ("B", "7.00"), ("C", "7.50"), ("OFFICIAL", "7.50")])
def test_valid(case, method, total):
    result, repairs = run(case, method)
    assert result["total_score"] == total and repairs == 0
    if method in ("C", "OFFICIAL"):
        assert result["criterion_scores"][0]["score"] == "4.50"
        assert result["criterion_scores"][0]["scoring_source"] == "DETERMINISTIC"


@pytest.mark.parametrize("change", ["total", "precision", "bounds", "unknown", "missing", "duplicate", "ref", "json", "feedback"])
def test_ab_rejects_without_repair(case, change):
    item = case[1]["A"][0]
    output = item["candidate"]
    rows = output["criterion_scores"]
    if change == "total": output["total_score"] = "1.00"
    if change == "precision": rows[0]["score"] = "5.000"
    if change == "bounds": rows[0]["score"] = "7.00"
    if change == "unknown": rows[0]["criterion_key"] = "bonus"
    if change == "missing": rows.pop()
    if change == "duplicate": rows[1] = rows[0]
    if change == "ref": rows[0]["evidence_refs"] = ["sandbox"]
    if change == "json": item["candidate"] = "{"
    if change == "feedback": output["feedback_for_student"] = case[0]["source"]
    with pytest.raises(ValueError, match="^(?!fixture exhausted)"):
        run(case, "A")


def test_targeted_repair(case):
    script = case[1]["C"]
    script.insert(0, {"status": "INVALID_JSON"})
    output, repairs = run(case, "C")
    assert repairs == 1 and output["total_score"] == "7.50"


def test_repair_budget_shared(case):
    script = case[1]["C"]
    bad = {"status": "INVALID_JSON"}
    script[:] = [bad, bad, script[0], bad, script[1]]
    with pytest.raises(ValueError, match="VALIDATION_EXHAUSTED"):
        run(case, "C")


def test_insufficient_is_terminal(case):
    row = case[1]["C"][0]["candidate"]
    row["status"] = "INSUFFICIENT_EVIDENCE"
    del row["score"], row["evidence_refs"]
    with pytest.raises(ValueError, match="INSUFFICIENT_EVIDENCE"):
        run(case, "C")


@pytest.mark.parametrize("field,value,code", [
    ("worker_correctness", "4.49", "WORKER_SCORE_MISMATCH"),
    ("total_weight", 0, "INSUFFICIENT_EVIDENCE"),
    ("verdict", "IE", "INVALID_SANDBOX"),
])
def test_worker_evidence(case, field, value, code):
    case[0]["sandbox"][field] = value
    with pytest.raises(ValueError, match=code):
        run(case, "OFFICIAL")


def test_missing_evidence(case):
    del case[0]["static"]
    with pytest.raises(ValueError, match="missing evidence"):
        run(case, "C")


def test_high_risk_requires_grounded_questions(case):
    case[0]["similarity"] = {"risk_level": "high", "matched_lines": [{"from_line": 2, "to_line": 2}]}
    questions = [
        {"question_type": "CODE_UNDERSTANDING", "question": "Which operands are combined?",
         "expected_answer": "Both arguments.", "evidence_lines": [{"from_line": 2, "to_line": 2}]},
        {"question_type": "BEHAVIOR_CHANGE", "question": "What if the right operand is zero?",
         "expected_answer": "The value on the left is returned.", "evidence_lines": [{"from_line": 2, "to_line": 2}]},
    ]
    case[1]["C"].extend([{"status": "OK", "candidate": []}, {"status": "OK", "candidate": questions}])
    output, repairs = run(case, "C")
    assert repairs == 1 and output["viva_questions"] == questions and output["plagiarism_flag"]
    case[0]["similarity"]["matched_lines"][0]["to_line"] = 3
    with pytest.raises(ValueError, match="INVALID_MATCHED_LINES"):
        run(case, "C")


def test_invalid_rubric(case):
    case[0]["rubric"]["criteria"][1]["key"] = "correctness"
    with pytest.raises(ValueError, match="INVALID_RUBRIC"):
        run(case, "A")


def test_handoff_matches_current_runner(case):
    folder = Path(__file__).resolve().parents[1] / "fixtures" / "scoring"
    for record in json.loads((folder / "validated.json").read_text()):
        assert run(case, record["method"]) == (record["output"], record["repair_rounds"])
    case[1].update(json.loads((folder / "invalid_ref.json").read_text()))
    with pytest.raises(ValueError, match="EVIDENCE_REFERENCE_INVALID"):
        run(case, "A")
