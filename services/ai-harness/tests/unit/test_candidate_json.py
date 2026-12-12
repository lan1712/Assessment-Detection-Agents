import json

import pytest

from src.assessment.score_mock import score_run
from src.providers.mock_provider import MockProvider
from test_scoring import case, private_schemas


@pytest.mark.parametrize("method", ["A", "B", "C", "OFFICIAL"])
def test_ambiguous_json_never_scores_without_validation(case, method):
    evidence, scripts = case
    script = scripts[method]
    raw = json.dumps(script[0]["candidate"])
    key = next(iter(script[0]["candidate"]))
    ambiguous = {"status": "OK", "candidate": '{"' + key + '":null,' + raw[1:]}
    calls = []

    class Recorder(MockProvider):
        def generate(self, prompt):
            calls.append(json.loads(prompt))
            return super().generate(prompt)

    provider = Recorder([ambiguous, *script])
    if method in ("A", "B"):
        with pytest.raises(ValueError, match="INVALID_JSON"):
            score_run(method, evidence, provider, private_schemas())
        assert len(calls) == 1
    else:
        _, repairs = score_run(method, evidence, provider, private_schemas())
        assert repairs == 1
        assert calls[1]["target"] == calls[0]["target"]
        assert calls[1]["error"] == "INVALID_JSON"
