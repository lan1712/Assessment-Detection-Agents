"""Opt-in synthetic HTTP RUN_TEST: no actual sandbox execution."""
import os
import json
import logging

import pytest

if os.environ.get("RUN_HTTP_INTEGRATION") != "1":
    pytest.skip("Private HTTP review integration is opt-in", allow_module_level=True)

from fastapi import FastAPI
from fastapi.testclient import TestClient
from api.runs_http import install_runs
from api.review_gate import make_review_gate

ID = "47ca846c-4e53-4109-b092-25666577dda7"
CASE = "d7a2a755-bece-4a35-8622-31e287597696"

BODY = {
    "run_id": ID,
    "mode": "RUN_TEST",
    "language": "python",
    "source_code": "synthetic-private-source",
    "test_cases": [
        {"test_case_id": CASE, "input": "synthetic-private-input",
         "expected_output": "synthetic-private-expected"}
    ],
}

KEY = "synthetic-private-key"
HEADERS = {"X-Internal-API-Key": KEY}


@pytest.fixture(autouse=True)
def capture_logger():
    logger = logging.getLogger("judge.correlation")
    old = logger.propagate
    logger.propagate = True
    try:
        yield
    finally:
        logger.propagate = old


class FakeRunner:
    def __init__(self):
        self.calls = 0

    def run_code(self, request, *, readiness_check):
        raise AssertionError("RUN_CODE not requested")

    def run_test(self, request, *, readiness_check):
        self.calls += 1
        return {
            "status": "DONE", "passed": 1, "total": 1,
            "test_results": [{"test_case_id": CASE, "verdict": "AC"}],
        }


@pytest.mark.parametrize("language", ["python", "cpp"])
def test_run_test_http(language, caplog):
    app = FastAPI()
    runner = FakeRunner()
    install_runs(app, api_key=KEY, runner=runner, readiness_check=lambda: True)
    client = TestClient(app)
    caplog.set_level("INFO", logger="judge.correlation")
    body = {**BODY, "language": language}
    assert client.post("/internal/v1/runs", json=body).status_code == 401
    response = client.post("/internal/v1/runs", json=body,
                           headers={**HEADERS, "X-Request-ID": "run-test-post-001"})
    assert response.status_code == 200
    expected = {"run_id": ID, "mode": "RUN_TEST", "status": "DONE",
                "passed": 1, "total": 1,
                "test_results": [{"test_case_id": CASE, "verdict": "AC"}]}
    assert response.json() == expected
    assert client.get("/internal/v1/runs/" + ID,
                      headers={**HEADERS, "X-Request-ID": "run-test-get-001"}).json() == expected
    assert client.post("/internal/v1/runs", json=body, headers=HEADERS).json() == expected
    assert client.post("/internal/v1/runs", json={**body, "source_code": "changed"},
                       headers=HEADERS).status_code == 409
    assert client.get("/internal/v1/runs/" + ID).status_code == 401
    assert runner.calls == 1
    records = [json.loads(r.getMessage()) for r in caplog.records
               if r.name == "judge.correlation"]
    for method, route, request_id in (
        ("POST", "/internal/v1/runs", "run-test-post-001"),
        ("GET", "/internal/v1/runs/{run_id}", "run-test-get-001"),
    ):
        assert records.count({"request_id": request_id, "method": method,
                              "route": route, "status": 200}) == 1

    for marker in ("synthetic-private-source", "synthetic-private-input",
                   "synthetic-private-expected", KEY):
        assert marker not in caplog.text
        assert marker not in response.text


def test_locked_gate_run_test(caplog):
    async def never_called(*args):
        raise AssertionError("Gate passed execution")
    client = TestClient(make_review_gate(never_called))
    caplog.set_level("INFO", logger="judge.correlation")
    response = client.post("/internal/v1/runs", json=BODY,
                           headers={**HEADERS, "X-Request-ID": "run-test-locked"})
    assert response.status_code == 503
    assert response.json() == {"error": "EXECUTION_DISABLED"}
    records = [json.loads(r.getMessage()) for r in caplog.records
               if r.name == "judge.correlation"]
    assert records == [{"request_id": "run-test-locked", "method": "POST",
                        "route": "/internal/v1/runs", "status": 503}]
