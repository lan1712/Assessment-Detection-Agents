import json

import pytest

from src.assessment.score_mock import score_run
from src.providers.mock_provider import MockProvider
from test_scoring import case, private_schemas


@pytest.mark.parametrize("method", ["C", "OFFICIAL"])
def test_viva_request_shows_only_verified_lines(case, method):
    inputs, scripts = case
    inputs["similarity"] = {"risk_level": "high", "matched_lines": [{"from_line": 2, "to_line": 2}]}
    calls = []

    class Recorder(MockProvider):
        def generate(self, prompt):
            calls.append(json.loads(prompt))
            return super().generate(prompt)

    with pytest.raises(ValueError, match="TIMEOUT"):
        score_run(method, inputs, Recorder([*scripts[method], {"status": "TIMEOUT"}]), private_schemas())
    viva = calls[-1]
    assert viva["target"] == "viva"
    prompt = json.loads(viva["prompt"])
    assert prompt["matched_source"] == [{"from_line": 2, "lines": ["    return left + right"]}]
    assert "def add" not in viva["prompt"]
    assert "expected_answer" not in prompt
