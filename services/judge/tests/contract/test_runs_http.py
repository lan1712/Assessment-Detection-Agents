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


class IdeRunner(Runner):
    def run_ide(self, request, *, readiness_check):
        return self.run_code(request, readiness_check=readiness_check), "RELEASED"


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


def test_ide_ledger_accepts_more_than_64_http_runs(tmp_path):
    from uuid import uuid4
    tmp_path.chmod(0o700)
    app = FastAPI()
    runner = IdeRunner()
    install_runs(app, api_key=HEADERS["X-Internal-API-Key"], runner=runner,
                 readiness_check=lambda: True, ledger_directory=tmp_path)
    with TestClient(app) as client:
        rows = [{**BODY, "run_id": str(uuid4())} for _ in range(70)]
        for row in rows:
            response = client.post("/internal/v1/runs", json=row, headers=HEADERS)
            assert response.status_code == 200, row["run_id"]
            assert response.json() == {
                "run_id": row["run_id"], "mode": "RUN_CODE", "status": "DONE", "output": "5\n",
                "box_status": "RELEASED"
            }
        for row in (rows[0], rows[64], rows[-1]):
            assert client.get("/internal/v1/runs/" + row["run_id"], headers=HEADERS).status_code == 200
            assert client.post("/internal/v1/runs", json=row, headers=HEADERS).status_code == 200
        assert client.post("/internal/v1/runs", json={**rows[0], "input": "changed"},
                           headers=HEADERS).status_code == 409
        assert client.get("/internal/v1/runs/" + rows[-1]["run_id"]).status_code == 401
    assert runner.calls == 70


def test_ide_box_status_is_independent_of_result(tmp_path):
    from uuid import uuid4

    class DirtyRunner(Runner):
        def run_ide(self, request, *, readiness_check):
            self.calls += 1
            return None, "QUARANTINED"

    tmp_path.chmod(0o700)
    app = FastAPI()
    runner = DirtyRunner()
    install_runs(app, api_key=HEADERS["X-Internal-API-Key"], runner=runner,
                 readiness_check=lambda: True, ledger_directory=tmp_path)
    row = {**BODY, "run_id": str(uuid4())}
    url = "/internal/v1/runs/" + row["run_id"]
    with TestClient(app) as client:
        # A normal GET for an unseen ID cannot acknowledge release or fence it.
        assert client.get(url, headers=HEADERS).status_code == 404
        expected = {"run_id": row["run_id"], "mode": row["mode"], "status": "FAILED",
                    "error_code": "RUN_OUTCOME_UNKNOWN", "box_status": "QUARANTINED"}
        for _ in range(2):
            response = client.post("/internal/v1/runs", json=row, headers=HEADERS)
            assert response.status_code == 200
            assert response.json() == expected
        result = client.get(url, headers=HEADERS)
        assert result.status_code == 200 and result.json() == expected
        assert client.get(url).status_code == 401
    assert runner.calls == 1
