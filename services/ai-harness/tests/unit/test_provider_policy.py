"""Regression cases for the synthetic provider, prompt binding and review policy."""
from copy import deepcopy
import hashlib
import json
import sys
from pathlib import Path

import pytest

from src.assessment.score_mock import score_run
from src.assessment.safety import safe_feedback
from src.prompts.registry import PromptRegistry
from src.providers.mock_provider import MockProvider
from src.viva import demo
from test_scoring import case, private_schemas


class Recorder(MockProvider):
    def __init__(self, replies):
        super().__init__(replies)
        self.calls = []

    def generate(self, prompt):
        self.calls.append(json.loads(prompt))
        return super().generate(prompt)


def high_risk(case):
    evidence, scripts = case
    path = Path(__file__).parents[1] / "fixtures/viva/high_risk_sum.json"
    fixture = json.loads(path.read_text(encoding="utf-8"))
    evidence["similarity"] = fixture["similarity"] | {"ai_explanation": "Same addition on line 2."}
    return evidence, scripts["OFFICIAL"], fixture["questions"]


@pytest.mark.parametrize("method,version", [("A", "v1"), ("B", "v1"), ("C", "v2"), ("OFFICIAL", "v3")])
def test_registry_drives_original_instructions_and_response_kind(case, method, version):
    inputs, scripts = case
    folder = private_schemas()
    provider = Recorder(scripts[method])
    score_run(method, inputs, provider, folder, prompt_version=version)
    expected = (folder.parent / "prompts" / f"{version}.effective.md").read_bytes()
    for call in provider.calls:
        prompt = json.loads(call["prompt"])
        assert prompt["instructions"].encode() == expected
        assert call["prompt_version"] == version
        assert call["prompt_sha256"] == hashlib.sha256(expected).hexdigest()
        assert call["response_kind"] in {"ab_candidate", "criterion_candidate", "feedback_candidate"}
        assert "test_case_id" not in call["prompt"]
        assert "sandbox_result_id" not in call["prompt"]
        if method in {"C", "OFFICIAL"}:
            assert set(prompt["tool_results"]) == {
                "get_sandbox_evidence", "get_static_evidence", "get_similarity_evidence"}
            assert "correctness" not in [c["target"] for c in provider.calls]


@pytest.mark.parametrize("method,version", [("A", "v3"), ("OFFICIAL", "v1"), ("C", "unknown")])
def test_wrong_method_or_version_never_calls_provider(case, method, version):
    inputs, scripts = case
    provider = Recorder(scripts[method])
    with pytest.raises(ValueError, match="PROMPT"):
        score_run(method, inputs, provider, private_schemas(), prompt_version=version)
    assert not provider.calls


def test_registry_checks_raw_bytes_and_keeps_loaded_version(tmp_path):
    (tmp_path / "config").mkdir()
    (tmp_path / "prompts").mkdir()
    rows = []
    for version in ("v1", "v2", "v3"):
        template = tmp_path / "prompts" / f"{version}.effective.md"
        template.write_bytes(b"Mock\r\n")
        rows.append({"version": version, "methods": ["A", "B"] if version == "v1" else ["C", "OFFICIAL"],
                     "effective_file": template.name, "sha256": hashlib.sha256(template.read_bytes()).hexdigest()})
    config = tmp_path / "config/prompt_registry.json"
    config.write_text(json.dumps({"entries": rows}), encoding="utf-8")
    loaded = PromptRegistry(tmp_path)
    template.write_bytes(b"Mock\n")
    assert loaded.select("C", "v3").instructions == "Mock\r\n"
    with pytest.raises(ValueError, match="PROMPT_HASH_MISMATCH"):
        PromptRegistry(tmp_path)
    rows[-1]["effective_file"] = "../v3.effective.md"
    config.write_text(json.dumps({"entries": rows}), encoding="utf-8")
    with pytest.raises(ValueError, match="INVALID_PROMPT_REGISTRY"):
        PromptRegistry(tmp_path)


def test_resume_preserves_feedback_repair_after_timeout(case, tmp_path):
    inputs, scripts = case
    style, feedback = scripts["C"]
    state = tmp_path / "retry.json"
    first = Recorder([style, {"status": "INVALID_JSON"}, {"status": "TIMEOUT"}])
    with pytest.raises(ValueError, match="TIMEOUT"):
        score_run("C", inputs, first, private_schemas(), run_state=state)
    retry = Recorder([feedback])
    _, repairs = score_run("C", inputs, retry, private_schemas(), run_state=state)
    assert repairs == 1
    assert [(call["target"], call["error"]) for call in retry.calls] == [("feedback", "INVALID_JSON")]


def test_resume_cannot_switch_prompt(case, tmp_path):
    inputs, scripts = case
    state = tmp_path / "run.json"
    with pytest.raises(ValueError, match="TIMEOUT"):
        score_run("C", inputs, Recorder([{"status": "TIMEOUT"}]), private_schemas(),
                  run_state=state, prompt_version="v2")
    with pytest.raises(ValueError, match="RUN_BINDING_MISMATCH"):
        score_run("C", inputs, Recorder(scripts["C"]), private_schemas(),
                  run_state=state, prompt_version="v3")


@pytest.mark.parametrize("unsafe", [
    "Here is the solution: def solve(x):\n    return x + 1",
    "int main() { return 0; }",
    "~~~python\nprint(42)\n~~~",
    "The hidden test input is 42.",
    "Đáp án vấn đáp: dùng phép cộng.",
    "Bạn đã đạo văn.",
    "See https://example.invalid/reports/scan/mock",
    "def add(left,right): return left+right",
    "The entire function body is: return left + right",
    "Solution: print(42)",
    "Review your code.\ud800",
])
def test_feedback_is_repaired_without_rescoring(case, unsafe):
    inputs, scripts = case
    style, feedback = scripts["OFFICIAL"]
    bad = {"status": "OK", "candidate": {"feedback_for_student": unsafe}}
    provider = Recorder([style, bad, feedback])
    result, repairs = score_run("OFFICIAL", inputs, provider, private_schemas())
    assert repairs == 1 and result["total_score"] == "7.50"
    assert [call["target"] for call in provider.calls] == ["style", "feedback", "feedback"]
    assert provider.calls[-1]["error"] == "FEEDBACK_UNSAFE"
    assert unsafe not in result["feedback_for_student"]


@pytest.mark.parametrize("change", ["copy", "blank_question", "blank_answer", "extra", "outside"])
def test_viva_repair_only_for_the_failed_component(case, change):
    inputs, script, questions = high_risk(case)
    bad = deepcopy(questions)
    if change == "copy":
        bad[1]["question"] = "   " + bad[0]["question"].upper()
    if change == "blank_question":
        bad[0]["question"] = "    "
    if change == "blank_answer":
        bad[0]["expected_answer"] = "   "
    if change == "extra":
        bad[0]["student_id"] = "synthetic"
    if change == "outside":
        bad[1]["evidence_lines"] = [{"from_line": 1, "to_line": 1}]
    provider = Recorder([*script, {"status": "OK", "candidate": bad},
                         {"status": "OK", "candidate": questions}])
    output, repairs = score_run("OFFICIAL", inputs, provider, private_schemas())
    assert repairs == 1 and output["viva_questions"] == questions
    assert [c["target"] for c in provider.calls] == ["style", "feedback", "viva", "viva"]
    viva = json.loads(provider.calls[-1]["prompt"])
    assert viva["instructions"] == json.loads(provider.calls[0]["prompt"])["instructions"]
    assert viva["ai_explanation"] == inputs["similarity"]["ai_explanation"]
    assert "def add" not in provider.calls[-1]["prompt"]


def test_short_answers_and_short_source_are_not_exposed():
    private = [{"question": "What is the result?", "expected_answer": "42"}]
    assert not safe_feedback("Result is 42.", "x=6*7", private)
    assert not safe_feedback("Use x=6*7 here.", "x=6*7", private)
    assert safe_feedback("Check line 142.", "x=6*7", private)


def test_feedback_cannot_repeat_a_lecturer_answer(case):
    inputs, script, questions = high_risk(case)
    leak = {"status": "OK", "candidate": {"feedback_for_student": questions[0]["expected_answer"]}}
    provider = Recorder([script[0], leak, {"status": "OK", "candidate": questions}, script[1]])
    output, repairs = score_run("OFFICIAL", inputs, provider, private_schemas())
    assert repairs == 1
    assert output["feedback_for_student"] == script[1]["candidate"]["feedback_for_student"]
    assert [c["target"] for c in provider.calls] == ["style", "feedback", "viva", "feedback"]
    assert questions[0]["expected_answer"] not in provider.calls[-1]["prompt"]


@pytest.mark.parametrize("value", ["person@example.invalid", 'api_key="synthetic-key-for-test"'])
def test_sensitive_text_stops_before_mock(case, value):
    inputs, scripts = case
    inputs["source"] += "# " + value
    inputs["sandbox"]["source_sha256"] = hashlib.sha256(inputs["source"].encode()).hexdigest()
    provider = Recorder(scripts["C"])
    with pytest.raises(ValueError, match="SAFETY_REVIEW_REQUIRED"):
        score_run("C", inputs, provider, private_schemas())
    assert not provider.calls


@pytest.mark.parametrize("reason", ["    ", "Please contact person@example.invalid"])
def test_invalid_reasoning_requires_a_corrected_score(case, reason):
    inputs, scripts = case
    bad = deepcopy(scripts["C"][0])
    bad["candidate"]["reasoning"] = reason
    provider = Recorder([bad, *scripts["C"]])
    result, repairs = score_run("C", inputs, provider, private_schemas())
    assert repairs == 1 and result["total_score"] == "7.50"
    assert [c["target"] for c in provider.calls] == ["style", "style", "feedback"]


@pytest.mark.parametrize("risk,version,count,repair", [("low", "v2", 0, False), ("high", "v3", 2, True)])
def test_demo_runs_assessment_and_viva(monkeypatch, capsys, risk, version, count, repair):
    argv = ["demo", str(private_schemas()), "--method", "OFFICIAL", "--risk", risk, "--prompt-version", version]
    if repair:
        argv.append("--simulate-repair")
    monkeypatch.setattr(sys, "argv", argv)
    demo.main()
    result = json.loads(capsys.readouterr().out)
    assert result["source_mode"] == "MOCK" and result["prompt_version"] == version
    assert result["repair_rounds"] == int(repair)
    assert result["total_score"] == "7.50"
    assert result["scores"] == {"correctness": "4.50", "style": "3.00"}
    assert result["plagiarism_flag"] is (risk == "high")
    assert len(result["lecturer_questions"]) == count
    assert "operands" in result["feedback_for_student"]
