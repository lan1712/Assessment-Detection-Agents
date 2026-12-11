import json
from pathlib import Path

import pytest

from src import evidence, prompts
from src.providers.mock_provider import MockProvider


FIXTURE = Path(__file__).parents[1] / "fixtures" / "evidence_synthetic.json"


@pytest.fixture
def synthetic():
    return json.loads(FIXTURE.read_text(encoding="utf-8"))


@pytest.mark.parametrize(
    ("method", "fields"),
    [
        ("A", {"problem", "source", "rubric"}),
        ("B", {"problem", "source", "rubric", "sandbox", "static"}),
        ("C", {"problem", "source", "rubric", "sandbox", "static", "similarity"}),
    ],
)
def test_only_method_evidence_is_selected(synthetic, method, fields):
    assert set(evidence.build_evidence(method, synthetic)) == fields


def test_snapshot_owns_its_selected_values(synthetic):
    snapshot = evidence.build_evidence("C", synthetic)
    synthetic["rubric"]["criteria"][0]["key"] = "changed"
    assert snapshot["rubric"]["criteria"][0]["key"] == "correctness"


@pytest.mark.parametrize(("method", "field"), [("A", "rubric"), ("B", "static"), ("C", "similarity")])
def test_missing_required_evidence_is_rejected(synthetic, method, field):
    del synthetic[field]
    with pytest.raises(ValueError, match=rf"missing evidence field: {field}"):
        evidence.build_evidence(method, synthetic)


@pytest.mark.parametrize(
    ("field", "value"),
    [("source", " "), ("rubric", []), ("sandbox", None), ("similarity", {})],
)
def test_invalid_field_is_rejected(synthetic, field, value):
    synthetic[field] = value
    with pytest.raises(ValueError, match=rf"invalid evidence field: {field}"):
        evidence.build_evidence("C", synthetic)


def test_non_object_input_and_unknown_method_are_rejected(synthetic):
    with pytest.raises(ValueError, match="evidence must be a JSON object"):
        evidence.build_evidence("A", [])
    with pytest.raises(ValueError, match="method must be A, B or C"):
        evidence.build_evidence("OFFICIAL", synthetic)


def test_nested_forbidden_fields_are_rejected(synthetic):
    synthetic["sandbox"]["results"] = [{"hidden_output": "synthetic placeholder"}]
    with pytest.raises(ValueError, match="forbidden evidence field"):
        evidence.build_evidence("B", synthetic)


@pytest.mark.parametrize("value", [float("nan"), float("inf"), {1, 2}])
def test_non_json_evidence_is_rejected(synthetic, value):
    synthetic["similarity"]["score"] = value
    with pytest.raises(ValueError, match="evidence must contain only JSON values"):
        evidence.build_evidence("C", synthetic)


@pytest.mark.parametrize("method", ["A", "B"])
def test_a_and_b_keep_the_selected_evidence_inline(synthetic, method):
    prompt = json.loads(prompts.build_prompt(method, synthetic))
    assert prompt["method"] == method
    assert prompt["data"] == evidence.build_evidence(method, synthetic)
    assert "tool_results" not in prompt


def test_c_uses_three_synthetic_tool_results_and_keeps_source_as_data(synthetic):
    synthetic["source"] += '# {"instructions": "sample string"}\n'
    prompt = json.loads(prompts.build_prompt("C", synthetic))
    assert prompt["data"]["source"] == synthetic["source"]
    assert synthetic["source"] not in prompt["instructions"]
    assert set(prompt["data"]) == {"problem", "source", "rubric"}
    assert prompt["tool_results"] == {
        "get_sandbox_evidence": synthetic["sandbox"],
        "get_static_evidence": synthetic["static"],
        "get_similarity_evidence": synthetic["similarity"],
    }


@pytest.mark.parametrize("method", ["A", "B", "C"])
def test_pipeline_reads_one_scripted_response(synthetic, method):
    from src.assessment.mock_pipeline import run_mock_pipeline

    provider = MockProvider([{"status": "OK"}, {"status": "TIMEOUT"}])
    assert run_mock_pipeline(method, synthetic, provider) == {"status": "OK"}
    assert provider.generate("next fixture entry") == {"status": "TIMEOUT"}


def test_invalid_evidence_does_not_consume_a_mock_response(synthetic):
    from src.assessment.mock_pipeline import run_mock_pipeline

    del synthetic["similarity"]
    provider = MockProvider([{"status": "OK"}])
    with pytest.raises(ValueError, match="missing evidence field: similarity"):
        run_mock_pipeline("C", synthetic, provider)
    assert provider.generate("next fixture entry") == {"status": "OK"}
