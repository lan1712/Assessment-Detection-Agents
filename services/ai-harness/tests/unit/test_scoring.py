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


def private_schemas():
    path = os.environ.get("TV3_SCHEMA_DIR")
    if not path:
        pytest.skip("Private schema pack required; set TV3_SCHEMA_DIR")
    return Path(path)


def run(case, method):
    evidence, scripts = case
    return score_run(method, evidence, MockProvider(scripts[method]), private_schemas())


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
    ("correctness_score", "4.49", "WORKER_SCORE_MISMATCH"),
    ("total_count", 0, "INVALID_SANDBOX"),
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


@pytest.mark.parametrize("verdict", ["AC", "WA", "TLE", "MLE", "RE", "OLE", "CE"])
def test_worker_verdict_and_half_up(case, verdict):
    sandbox = case[0]["sandbox"]
    tests = sandbox["test_results"]
    # 2.02 * 1 / 4 = 0.505
    case[0]["rubric"]["criteria"][0]["max_score"] = "2.02"
    case[0]["rubric"]["criteria"][1]["max_score"] = "7.98"
    for index, row in enumerate(tests):
        if verdict == "CE":
            row.update(verdict="NOT_RUN", runtime_ms=None, memory_kib=None)
        else:
            row["verdict"] = "AC" if index == 0 else verdict
    score = {"AC": "2.02", "CE": "0.00"}.get(verdict, "0.51")
    sandbox.update(verdict=verdict, passed_count=sum(t["verdict"] == "AC" for t in tests),
                   correctness_score=score)
    result, _ = run(case, "OFFICIAL")
    assert result["criterion_scores"][0]["score"] == score


@pytest.mark.parametrize("method", ["B", "C", "OFFICIAL"])
@pytest.mark.parametrize("change", ["ie", "legacy", "weight", "count", "ordinal", "duplicate",
                                     "first_failure", "not_run", "ce_metrics", "wrong_source"])
def test_bad_sandbox_never_calls_provider(case, method, change, monkeypatch):
    s = case[0]["sandbox"]
    t = s["test_results"]
    if change == "ie":
        s["verdict"] = "IE"
    if change == "legacy":
        case[0]["sandbox"] = {"verdict": "WA", "passed_weight": 3, "total_weight": 4,
                              "worker_correctness": "4.50"}
    if change == "weight":
        t[0]["weight"] = 2
    if change == "count":
        s["passed_count"] = 2
    if change == "ordinal":
        t[1]["ordinal"] = 1
    if change == "duplicate":
        t[1]["test_case_id"] = t[0]["test_case_id"]
    if change == "first_failure":
        s["verdict"] = "RE"
    if change == "not_run":
        t[2]["verdict"] = "NOT_RUN"
    if change == "ce_metrics":
        s.update(verdict="CE", passed_count=0, correctness_score="0.00")
        for row in t:
            row["verdict"] = "NOT_RUN"
    if change == "wrong_source":
        s["source_sha256"] = "0" * 64
    monkeypatch.setattr(MockProvider, "generate", lambda *_: pytest.fail("provider called"))
    with pytest.raises(ValueError, match="INVALID_SANDBOX"):
        run(case, method)


@pytest.mark.parametrize("method", ["C", "OFFICIAL"])
def test_resume_after_timeout_preserves_targets_and_budget(case, method, tmp_path):
    evidence, scripts = case
    style, feedback = scripts[method]
    invalid = {"status": "INVALID_JSON"}
    state = tmp_path / "run.json"

    def attempt(script):
        return score_run(method, evidence, MockProvider(script), private_schemas(),
                         run_state=state)

    with pytest.raises(ValueError, match="TIMEOUT"):
        attempt([invalid, style, invalid, {"status": "TIMEOUT"}])
    with pytest.raises(ValueError, match="VALIDATION_EXHAUSTED"):
        attempt([invalid, feedback])
    with pytest.raises(ValueError, match="VALIDATION_EXHAUSTED"):
        attempt([feedback])


def test_resume_only_pending_feedback(case, tmp_path):
    evidence, scripts = case
    style, feedback = scripts["C"]
    state = tmp_path / "run.json"
    schemas = private_schemas()
    with pytest.raises(ValueError, match="TIMEOUT"):
        score_run("C", evidence, MockProvider([style, {"status": "INVALID_JSON"}, {"status": "TIMEOUT"}]),
                  schemas, run_state=state)
    result, repairs = score_run("C", evidence, MockProvider([feedback]), schemas, run_state=state)
    assert (result["total_score"], repairs) == ("7.50", 1)
    evidence["problem"] += " Changed"
    with pytest.raises(ValueError, match="RUN_BINDING_MISMATCH"):
        score_run("C", evidence, MockProvider([feedback]), schemas, run_state=state)


@pytest.mark.parametrize("scenario", ["valid", "missing", "out_of_source", "outside_match", "medium"])
def test_viva_handoff(case, scenario):
    fixture = Path(__file__).resolve().parents[1] / "fixtures/viva/high_risk_sum.json"
    viva = json.loads(fixture.read_text())
    similarity = case[0]["similarity"] = viva["similarity"]
    if scenario == "medium":
        similarity.update(risk_level="medium", matched_lines=[])
        output, repairs = run(case, "C")
        assert (output["plagiarism_flag"], output["viva_questions"], repairs) == (False, [], 0)
        return
    if scenario == "missing":
        similarity.pop("matched_lines")
    if scenario == "out_of_source":
        similarity["matched_lines"][0]["to_line"] = 3
    if scenario in {"missing", "out_of_source"}:
        with pytest.raises(ValueError, match="INSUFFICIENT_EVIDENCE|INVALID_MATCHED_LINES"):
            run(case, "C")
        return
    if scenario == "outside_match":
        viva["questions"][0]["evidence_lines"] = [{"from_line": 1, "to_line": 1}]
    case[1]["C"].extend([{"status": "OK", "candidate": viva["questions"]}] * 3)
    if scenario == "outside_match":
        with pytest.raises(ValueError, match="VALIDATION_EXHAUSTED: VIVA_VALIDATION_FAILED"):
            run(case, "C")
    else:
        output, repairs = run(case, "C")
        assert (output["viva_questions"], repairs) == (viva["questions"], 0)


@pytest.mark.parametrize("limit", [0, 1])
def test_lower_repair_allowance(case, limit, tmp_path):
    evidence, scripts = case
    script = [{"status": "INVALID_JSON"}] * (limit + 1) + scripts["C"]
    state = tmp_path / "limited.json"
    with pytest.raises(ValueError, match="VALIDATION_EXHAUSTED"):
        score_run("C", evidence, MockProvider(script), private_schemas(), run_state=state,
                  repair_limit=limit)
    assert json.loads(state.read_text())["repairs"] == limit
