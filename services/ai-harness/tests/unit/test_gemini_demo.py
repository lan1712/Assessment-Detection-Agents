"""Never connect to Google in CI, including when a developer has a real key."""
import json
import os
from pathlib import Path

import httpx
import pytest

from src.assessment import gemini_demo as demo
from src.assessment.safety import safe_feedback


@pytest.mark.parametrize("text", [
    "Viva questions: 1. What happens?",
    "Câu hỏi vấn đáp cho lớp",
    "Hãy đọc dòng 2. (Trả lời: Cộng hai số.)",
    "Đáp án: Lấy hiệu.",
    "Oral examination questions: why?",
])
def test_student_text_must_not_contain_lecturer_material(text):
    assert not safe_feedback(text, "x = 42", [])


@pytest.fixture(autouse=True)
def offline(monkeypatch):
    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", lambda *_: pytest.fail("network"))
    monkeypatch.setenv("GEMINI_API_KEY", "synthetic-test-only")


def test_no_implicit_calls(monkeypatch):
    monkeypatch.setattr("sys.argv", ["demo", "."])
    with pytest.raises(SystemExit) as exc:
        demo.main()
    assert exc.value.code == 2


def test_no_key_needed(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY")
    if not os.getenv("TV3_SCHEMA_DIR"):
        pytest.skip("local schemas required")
    result = demo.run(Path(os.environ["TV3_SCHEMA_DIR"]), "C", mock=True)
    assert result["source_mode"] == "MOCK"
    assert result["output"]["total_score"] == "7.50"
    assert result["calls"] == 3


def test_changed_sample_stays_local(monkeypatch, tmp_path):
    sample = tmp_path / "example.json"
    sample.write_text("{}", encoding="utf-8")
    monkeypatch.setattr(demo, "SAMPLE", sample)
    with pytest.raises(ValueError, match="SAMPLE_CHANGED"):
        demo.run(Path("."), "C", mock=True)


@pytest.mark.parametrize("method,scenario", [("A", "ok"), ("C", "ok"), ("C", "limit"), ("C", "invalid")])
def test_mock_requests_and_failure_handling(monkeypatch, method, scenario):
    if not os.getenv("TV3_SCHEMA_DIR"):
        pytest.skip("local schemas required")
    schemas = Path(os.environ["TV3_SCHEMA_DIR"])
    original = httpx.MockTransport.handle_request
    calls = []

    def respond(self, request):
        assert request.url.host == "generativelanguage.googleapis.com"
        assert request.headers["x-goog-api-key"] == "test-only"
        assert b"synthetic-test-only" not in request.content
        assert b"test_case_id" not in request.content
        body = json.loads(request.content)
        assert "draft" not in body["systemInstruction"]["parts"][0]["text"]
        if len(calls) == 1 and scenario == "ok":
            assert "lecturer answers" not in str(body)
            assert "matched_lines" not in str(body)
            assert "correctness_score" not in str(body)
        if len(calls) == 2 and scenario == "ok":
            assert "unrelated algorithms" in body["systemInstruction"]["parts"][0]["text"]
        calls.append(json.loads(body["contents"][0]["parts"][0]["text"])["target"])
        if scenario == "limit":
            return httpx.Response(429, text="synthetic-test-only")
        if scenario == "invalid":
            return httpx.Response(200, json={"candidates": [{"finishReason": "STOP",
                "content": {"parts": [{"text": "{"}]}}]})
        return original(self, request)

    monkeypatch.setattr(httpx.MockTransport, "handle_request", respond)
    if scenario != "ok":
        with pytest.raises(ValueError, match="RATE_LIMIT|VALIDATION_EXHAUSTED"):
            demo.run(schemas, method, mock=True)
        assert len(calls) == (1 if scenario == "limit" else 3)
        return
    result = demo.run(schemas, method, mock=True)
    assert result["source_mode"] == "MOCK"
    assert calls == (["baseline"] if method == "A" else ["style", "feedback", "viva"])
    assert result["calls"] == len(calls)
    assert len(result["output"]["viva_questions"]) == (0 if method == "A" else 2)


def test_piped_json_preserves_vietnamese(monkeypatch, capsys):
    monkeypatch.setattr("sys.argv", ["demo", ".", "--mock"])
    monkeypatch.setattr(demo, "run", lambda *_a, **_kw: {"feedback": "Giải thích phép cộng"})
    demo.main()
    printed = capsys.readouterr().out
    assert printed.isascii()
    assert json.loads(printed)["feedback"] == "Giải thích phép cộng"


def test_direct_run_never_dispatches_implicitly(monkeypatch):
    monkeypatch.setattr(demo, "_grade", lambda *_: pytest.fail("unexpected grading"))
    with pytest.raises(ValueError, match="LIVE_DISABLED"):
        demo.run(Path("."), "C")


@pytest.mark.parametrize("flag", ["--live-free-tier", "--live", "--mo"])
def test_invalid_flags_stop_before_dispatch(monkeypatch, flag):
    monkeypatch.setattr("sys.argv", ["demo", ".", flag])
    monkeypatch.setattr(demo, "run", lambda *_a, **_kw: pytest.fail("unexpected dispatch"))
    with pytest.raises(SystemExit) as exc:
        demo.main()
    assert exc.value.code == 2
