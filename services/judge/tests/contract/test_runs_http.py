"""Opt-in HTTP review, no native execution."""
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

ID = "31a261c6-f64c-4f20-9582-5df6479252ed"
BODY = {"run_id": ID, "mode": "RUN_CODE", "language": "python",
        "source_code": "private-source-marker", "input": "private-input-marker"}
HEADERS = {"X-Internal-API-Key": "private-key-marker", "X-Request-ID": "be-runs-001"}

@pytest.fixture(autouse=True)
def capture_logger():
    logger = logging.getLogger("judge.correlation")
    old = logger.propagate
    logger.propagate = True
    try:
        yield
    finally:
        logger.propagate = old


class Runner:
    calls = 0
    def run_code(self, request, *, readiness_check):
        self.calls += 1
        return {"status": "DONE", "output": "5\n"}


def test_http_and_correlation(caplog):
    app = FastAPI()
    runner = Runner()
    install_runs(app, api_key=HEADERS["X-Internal-API-Key"], runner=runner, readiness_check=lambda: True)
    client = TestClient(app)
    caplog.set_level("INFO", logger="judge.correlation")
    assert client.post("/internal/v1/runs", json=BODY).status_code == 401
    response = client.post("/internal/v1/runs", json=BODY, headers=HEADERS)
    assert response.status_code == 200
    assert response.json() == {"run_id": ID, "mode": "RUN_CODE", "status": "DONE", "output": "5\n"}
    headers = {**HEADERS, "X-Request-ID": "be-runs-002"}
    assert client.get("/internal/v1/runs/" + ID, headers=headers).json() == response.json()
    assert runner.calls == 1
    rec = [json.loads(r.message) for r in caplog.records if r.name == "judge.correlation"]
    assert {"request_id": "be-runs-002", "method": "GET", "route": "/internal/v1/runs/{run_id}", "status": 200} in rec
    assert all(marker not in caplog.text for marker in (
        "private-source-marker", "private-input-marker", "private-key-marker"
    ))


def test_locked_gate_runs(caplog):
    def never_called(*args):
        raise AssertionError("Application reached")
    client = TestClient(make_review_gate(never_called), backend="asyncio")
    caplog.set_level("INFO", logger="judge.correlation")
    # Disable lifespan for this bare ASGI probe by not using context manager.
    assert client.post("/internal/v1/runs", json=BODY, headers=HEADERS).status_code == 503
    assert client.get("/internal/v1/runs/" + ID, headers={**HEADERS,"X-Request-ID":"be-runs-002"}).status_code == 503
    records = [json.loads(r.message) for r in caplog.records if r.name == "judge.correlation"]
    assert records == [
        {"request_id":"be-runs-001","method":"POST","route":"/internal/v1/runs","status":503},
        {"request_id":"be-runs-002","method":"GET","route":"/internal/v1/runs/{run_id}","status":503},
    ]
