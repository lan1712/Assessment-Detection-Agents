from pathlib import Path

import pytest

from src.providers.mock_provider import MockProvider

FIXTURE = Path(__file__).resolve().parents[1] / "fixtures" / "mock_responses.json"


def test_scripted_responses_in_order():
    provider = MockProvider.from_file(FIXTURE)
    assert [provider.generate("synthetic prompt")["status"] for _ in range(5)] == [
        "OK", "TIMEOUT", "RATE_LIMIT", "INVALID_JSON", "AUTH_ERROR"
    ]


def test_exhaustion_does_not_wrap_or_fallback():
    provider = MockProvider([{"status": "OK"}])
    provider.generate("first")
    with pytest.raises(ValueError, match="fixture exhausted"):
        provider.generate("second")
    with pytest.raises(ValueError, match="fixture exhausted"):
        provider.generate("third")


def test_constructor_copies_nested_input():
    script = [{"status": "OK", "candidate": {"score": "2.00"}}]
    provider = MockProvider(script)
    script[0]["candidate"]["score"] = "99.00"
    assert provider.generate("a")["candidate"]["score"] == "2.00"


def test_returned_response_cannot_mutate_remaining_script():
    shared = {"status": "OK", "candidate": {"score": "2.00"}}
    provider = MockProvider([shared, shared])
    result = provider.generate("a")
    result["candidate"]["score"] = "99.00"
    assert provider.generate("b")["candidate"]["score"] == "2.00"


def test_instances_have_independent_cursors_and_ignore_prompt():
    a, b = MockProvider.from_file(FIXTURE), MockProvider.from_file(FIXTURE)
    assert a.generate("one") == b.generate("different prompt")
    assert a.generate("next")["status"] == "TIMEOUT"
    c = MockProvider.from_file(FIXTURE)
    assert c.generate("anything")["status"] == "OK"


def test_live_mode_is_rejected():
    with pytest.raises(ValueError, match="LIVE_DISABLED"):
        MockProvider([{"status": "OK"}], mode="LIVE")


@pytest.mark.parametrize("script", [[], {}, [None], [{"status": "OTHER"}], [{}]])
def test_malformed_script_rejected(script):
    with pytest.raises(ValueError, match="invalid mock script"):
        MockProvider(script)


def test_malformed_fixture_file_rejected(tmp_path):
    fixture = tmp_path / "invalid.json"
    fixture.write_text("not-json", encoding="utf-8")
    with pytest.raises(ValueError, match="invalid mock fixture"):
        MockProvider.from_file(fixture)
