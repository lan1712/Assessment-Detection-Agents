import hashlib
import os

from unittest.mock import MagicMock
from uuid import uuid4

import pytest

if (
    os.environ.get("RUN_RC1_INTEGRATION") != "1"
    or os.environ.get("RUN_HTTP_INTEGRATION") != "1"
):
    pytest.skip(
        "Private RC1 HTTP integration is opt-in",
        allow_module_level=True,
    )

from fastapi.testclient import TestClient

from api.contract import RC1Contract
from api.native_http import create_native_app
from execution.test_runner import TestRunner

from execution.models import (
    ExecutionResult,
    ExecutionStatus,
    PreparationResult,
    PreparationStatus,
)


KEY = "synthetic-native-test-key"
HEADERS = {"X-Internal-API-Key": KEY}


def make_request():
    source = "print(input())"

    return {
        "schema_version": "1.1",
        "job_id": str(uuid4()),
        "generation": 1,
        "fencing_token": "1",
        "submission_id": str(uuid4()),
        "source_sha256": hashlib.sha256(
            source.encode()
        ).hexdigest(),
        "test_set_hash": "a" * 64,
        "language": "python",
        "source_code": source,
        "resource_profile": "python-v1",
        "deployment_epoch": str(uuid4()),
        "test_cases": [
            {
                "test_case_id": str(uuid4()),
                "input": "42",
                "expected_output": "42",
                "weight": "1.00",
            }
        ],
    }


@pytest.fixture
def runtime():
    contract = RC1Contract(
        os.environ["JUDGE_RC1_SCHEMA"]
    )

    backend = MagicMock()

    backend.prepare.return_value = PreparationResult(
        PreparationStatus.SUCCESS
    )

    backend.run.return_value = ExecutionResult(
        status=ExecutionStatus.SUCCESS,
        stdout="42\n",
        runtime_ms=10,
        wall_time_ms=12,
        memory_kib=2048,
    )

    factory = MagicMock(return_value=backend)

    runner = TestRunner(
        backend_factory=factory,
        judge_version="synthetic-test",
        compiler_versions={
            "cpp": "synthetic-cpp",
            "python": "synthetic-python",
        },
        isolate_version="synthetic-isolate",
    )

    ready = MagicMock(return_value=True)

    app = create_native_app(
        contract=contract,
        api_key=KEY,
        runner=runner,
        readiness_check=ready,
    )

    return (
        TestClient(app),
        backend,
        factory,
        ready,
        contract,
    )


def submit(client, request=None):
    return client.post(
        "/internal/v1/judge",
        json=(
            make_request()
            if request is None
            else request
        ),
        headers=HEADERS,
    )


def test_native_ac(runtime):
    client, backend, factory, _, contract = runtime

    req = make_request()
    response = submit(client, req)

    assert response.status_code == 200

    body = response.json()
    contract.validate("JudgeResponse", body)

    data = body["data"]

    assert data["overall_verdict"] == "AC"
    assert data["passed_weight"] == "1.00"
    assert data["job_id"] == req["job_id"]
    assert data["fencing_token"] == req["fencing_token"]
    assert data["judge_version"] == "synthetic-test"

    factory.assert_called_once()
    backend.prepare.assert_called_once()
    backend.run.assert_called_once_with(
        input_data="42"
    )
    backend.cleanup.assert_called_once()


@pytest.mark.parametrize("status,verdict", [
    (ExecutionStatus.SUCCESS, "WA"),
    (ExecutionStatus.TIME_LIMIT, "TLE"),
    (ExecutionStatus.MEMORY_LIMIT, "MLE"),
    (ExecutionStatus.RUNTIME_ERROR, "RE"),
    (ExecutionStatus.OUTPUT_LIMIT, "OLE"),
])
def test_native_verdict(runtime, status, verdict):
    client, backend, _, _, contract = runtime

    backend.run.return_value = ExecutionResult(
        status=status,
        stdout="wrong",
        runtime_ms=10,
        wall_time_ms=12,
        memory_kib=2048,
        output_truncated=(
            status is ExecutionStatus.OUTPUT_LIMIT
        ),
    )

    response = submit(client)

    assert response.status_code == 200

    body = response.json()
    contract.validate("JudgeResponse", body)

    assert body["data"]["overall_verdict"] == verdict
    assert body["data"]["passed_tests"] == 0

    backend.cleanup.assert_called_once()


def test_native_ce(runtime):
    client, backend, _, _, contract = runtime

    backend.prepare.return_value = PreparationResult(
        PreparationStatus.COMPILE_ERROR
    )

    response = submit(client)

    assert response.status_code == 200

    body = response.json()
    contract.validate("JudgeResponse", body)

    data = body["data"]

    assert data["overall_verdict"] == "CE"
    assert data["compilation_status"] == "CE"

    item = data["test_results"][0]

    assert item["verdict"] == "NOT_RUN"
    assert item["runtime_ms"] is None

    backend.run.assert_not_called()
    backend.cleanup.assert_called_once()


def test_technical_error(runtime):
    client, backend, _, _, contract = runtime

    backend.prepare.return_value = PreparationResult(
        PreparationStatus.TECHNICAL_ERROR
    )

    response = submit(client)

    assert response.status_code == 503

    body = response.json()
    contract.validate("Error", body)

    assert body["success"] is False
    assert "data" not in body

    backend.cleanup.assert_called_once()


def test_cleanup_failure(runtime):
    client, backend, factory, _, contract = runtime

    backend.cleanup.side_effect = RuntimeError(
        "private diagnostic"
    )

    response = submit(client)

    assert response.status_code == 503

    contract.validate("Error", response.json())

    assert "private diagnostic" not in response.text

    assert submit(client).status_code == 503

    factory.assert_called_once()


def test_invalid_hash(runtime):
    client, _, factory, _, _ = runtime

    req = make_request()
    req["source_sha256"] = "0" * 64

    response = submit(client, req)

    assert response.status_code == 422

    factory.assert_not_called()


def test_invalid_schema(runtime):
    client, _, factory, _, _ = runtime

    req = make_request()
    del req["job_id"]

    response = submit(client, req)

    assert response.status_code == 422

    factory.assert_not_called()


def test_unauthorized(runtime):
    client, _, factory, _, _ = runtime

    response = client.post(
        "/internal/v1/judge",
        json=make_request(),
    )

    assert response.status_code == 401

    factory.assert_not_called()


def test_not_ready_blocks_execution(runtime):
    client, _, factory, ready, contract = runtime

    ready.return_value = False

    response = submit(client)

    assert response.status_code == 503

    contract.validate("Error", response.json())

    factory.assert_not_called()


def test_readiness_exception(runtime):
    client, _, factory, ready, _ = runtime

    ready.side_effect = RuntimeError(
        "private diagnostic"
    )

    response = submit(client)

    assert response.status_code == 503
    assert "private diagnostic" not in response.text

    factory.assert_not_called()


def test_health_ready(runtime):
    client, _, _, _, contract = runtime

    response = client.get(
        "/health/ready",
        headers=HEADERS,
    )

    assert response.status_code == 200

    contract.validate("Health", response.json())


def test_health_not_ready(runtime):
    client, _, _, ready, contract = runtime

    ready.return_value = False

    response = client.get(
        "/health/ready",
        headers=HEADERS,
    )

    assert response.status_code == 503

    contract.validate("Error", response.json())


def test_health_live_when_not_ready(runtime):
    client, _, _, ready, _ = runtime

    ready.return_value = False

    response = client.get(
        "/health/live",
        headers=HEADERS,
    )

    assert response.status_code == 200


def test_health_unauthorized(runtime):
    client, _, _, ready, _ = runtime

    response = client.get("/health/ready")

    assert response.status_code == 401

    ready.assert_not_called()


def test_no_mock_fallback(runtime):
    client, _, factory, ready, _ = runtime

    ready.return_value = False

    response = submit(client)

    assert response.status_code == 503
    assert response.json()["success"] is False

    factory.assert_not_called()


def test_busy_runtime_rejects_concurrent_request(runtime):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event

    client, backend, factory, ready, _ = runtime

    entered = Event()
    release = Event()

    original = backend.prepare.return_value

    def blocked_prepare(**kwargs):
        entered.set()

        if not release.wait(timeout=10):
            raise RuntimeError("Synthetic timeout")

        return original

    backend.prepare.side_effect = blocked_prepare

    with ThreadPoolExecutor(max_workers=1) as pool:
        future = pool.submit(submit, client)

        try:
            assert entered.wait(timeout=5)

            ready.reset_mock()

            health = client.get(
                "/health/ready",
                headers=HEADERS,
            )

            assert health.status_code == 503

            assert submit(client).status_code == 503

            ready.assert_not_called()
            factory.assert_called_once()

        finally:
            release.set()

        assert future.result(timeout=10).status_code == 200

    assert client.get(
        "/health/ready",
        headers=HEADERS,
    ).status_code == 200

    backend.cleanup.assert_called_once()


def test_quarantined_runtime_skips_readiness_probe(runtime):
    client, backend, factory, ready, _ = runtime

    backend.cleanup.side_effect = RuntimeError(
        "Synthetic cleanup failure"
    )

    assert submit(client).status_code == 503

    ready.reset_mock()

    assert client.get(
        "/health/ready",
        headers=HEADERS,
    ).status_code == 503

    assert submit(client).status_code == 503

    ready.assert_not_called()
    factory.assert_called_once()


def test_final_response_limit(runtime, monkeypatch):
    from api import http_app

    client, backend, _, _, contract = runtime

    normal = submit(client)

    assert normal.status_code == 200

    size = len(normal.content)

    monkeypatch.setattr(
        http_app,
        "MAX_RESPONSE_BYTES",
        size,
    )

    exact = submit(client)

    assert exact.status_code == 200

    monkeypatch.setattr(
        http_app,
        "MAX_RESPONSE_BYTES",
        size - 1,
    )

    oversized = submit(client)

    assert oversized.status_code == 500

    body = oversized.json()

    contract.validate("Error", body)

    assert body["success"] is False
    assert body["error"]["retryable"] is False
    assert "data" not in body

    assert backend.cleanup.call_count == 3


def test_final_unavailable_retry_policy(runtime):
    client, _, factory, ready, contract = runtime

    ready.return_value = False

    response = submit(client)

    assert response.status_code == 503

    body = response.json()

    contract.validate("Error", body)

    assert body["error"]["retryable"] is False
    assert "data" not in body

    factory.assert_not_called()


def test_final_cleanup_retry_policy(runtime):
    client, backend, factory, _, contract = runtime

    backend.cleanup.side_effect = RuntimeError(
        "SYNTHETIC_CLEANUP_FAILURE"
    )

    response = submit(client)

    assert response.status_code == 503

    body = response.json()

    contract.validate("Error", body)

    assert body["error"]["retryable"] is False
    assert "data" not in body
    assert "SYNTHETIC_CLEANUP_FAILURE" not in response.text

    subsequent = submit(client)

    assert subsequent.status_code == 503
    assert subsequent.json()["error"]["retryable"] is False

    factory.assert_called_once()


def test_final_busy_retry_policy(runtime):
    client, _, factory, _, contract = runtime

    runner = client.app.state.integration._runner

    with runner._lock:
        response = submit(client)

    assert response.status_code == 503

    body = response.json()

    contract.validate("Error", body)

    assert body["error"]["retryable"] is True
    assert "data" not in body

    factory.assert_not_called()


# Issue #108: HTTP correlation logging

def _assert_correlation_record(caplog, request_id, status):
    import json

    records = [
        record for record in caplog.records
        if record.name == "judge.correlation"
    ]

    assert len(records) == 1, (
        "Expected exactly one correlation record"
    )

    payload = json.loads(records[0].getMessage())

    assert payload == {
        "request_id": request_id,
        "method": "POST",
        "route": "/internal/v1/judge",
        "status": status,
    }


def test_correlation_fixed_request_id(runtime, caplog):
    client, _, _, _, contract = runtime

    caplog.set_level("INFO")

    request_id = "be-correlation-test-001"

    response = client.post(
        "/internal/v1/judge",
        json=make_request(),
        headers={
            **HEADERS,
            "X-Request-ID": request_id,
        },
    )

    assert response.status_code == 200

    contract.validate(
        "JudgeResponse", response.json()
    )

    _assert_correlation_record(
        caplog, request_id, 200
    )


def test_correlation_no_sensitive_values(runtime, caplog):
    client, backend, _, _, contract = runtime

    caplog.set_level("INFO")

    request_id = "be-correlation-security-001"

    source = "print('synthetic-source-marker-108')"
    input_value = "synthetic-input-marker-108"
    expected = "synthetic-answer-marker-108"
    fencing = "9876543210987654321"

    payload = make_request()

    payload["source_code"] = source
    payload["source_sha256"] = hashlib.sha256(
        source.encode("utf-8")
    ).hexdigest()

    payload["fencing_token"] = fencing

    payload["test_cases"][0]["input"] = input_value
    payload["test_cases"][0]["expected_output"] = expected

    backend.run.return_value = ExecutionResult(
        status=ExecutionStatus.SUCCESS,
        stdout=expected + "\n",
        runtime_ms=10,
        wall_time_ms=12,
        memory_kib=2048,
    )

    response = client.post(
        "/internal/v1/judge",
        json=payload,
        headers={
            **HEADERS,
            "X-Request-ID": request_id,
            "X-Synthetic-Private": "private-header-marker-108",
        },
    )

    assert response.status_code == 200

    contract.validate(
        "JudgeResponse", response.json()
    )

    for sensitive in (
        KEY,
        source,
        "synthetic-source-marker-108",
        input_value,
        expected,
        fencing,
        "private-header-marker-108",
    ):
        assert sensitive not in caplog.text

    _assert_correlation_record(
        caplog, request_id, 200
    )


def test_correlation_unauthorized(runtime, caplog):
    client, _, factory, _, contract = runtime

    caplog.set_level("INFO")

    request_id = "be-correlation-unauthorized-001"

    response = client.post(
        "/internal/v1/judge",
        json=make_request(),
        headers={
            "X-Request-ID": request_id,
        },
    )

    assert response.status_code == 401

    contract.validate("Error", response.json())

    factory.assert_not_called()

    _assert_correlation_record(
        caplog, request_id, 401
    )


def test_correlation_not_ready(runtime, caplog):
    client, _, factory, ready, contract = runtime

    caplog.set_level("INFO")

    ready.return_value = False

    request_id = "be-correlation-not-ready-001"

    response = client.post(
        "/internal/v1/judge",
        json=make_request(),
        headers={
            **HEADERS,
            "X-Request-ID": request_id,
        },
    )

    assert response.status_code == 503

    contract.validate("Error", response.json())

    factory.assert_not_called()

    _assert_correlation_record(
        caplog, request_id, 503
    )


def test_correlation_invalid_json(runtime, caplog):
    client, _, factory, _, contract = runtime

    caplog.set_level("INFO")

    request_id = "be-correlation-invalid-json-001"

    response = client.post(
        "/internal/v1/judge",
        content=b"{invalid-json",
        headers={
            **HEADERS,
            "Content-Type": "application/json",
            "X-Request-ID": request_id,
        },
    )

    assert response.status_code == 400

    contract.validate("Error", response.json())

    factory.assert_not_called()

    _assert_correlation_record(
        caplog, request_id, 400
    )


def test_correlation_maximum_valid_id(runtime, caplog):
    client, _, _, _, contract = runtime

    caplog.set_level("INFO")

    request_id = "Aa0._-" + ("x" * 58)

    assert len(request_id) == 64

    response = client.post(
        "/internal/v1/judge",
        json=make_request(),
        headers={
            **HEADERS,
            "X-Request-ID": request_id,
        },
    )

    assert response.status_code == 200

    contract.validate(
        "JudgeResponse", response.json()
    )

    _assert_correlation_record(
        caplog, request_id, 200
    )


@pytest.mark.parametrize(
    "values",
    [
        [],
        [""],
        ["bad request id"],
        ["x" * 65],
        ["first-id", "second-id"],
    ],
)
def test_correlation_invalid_id_fallback(
    runtime, caplog, values
):
    import json
    from uuid import UUID

    client, _, factory, _, contract = runtime
    caplog.set_level("INFO")

    response = client.post(
        "/internal/v1/judge",
        json=make_request(),
        headers=[
            ("X-Request-ID", value)
            for value in values
        ],
    )

    assert response.status_code == 401
    contract.validate("Error", response.json())
    factory.assert_not_called()

    records = [
        record for record in caplog.records
        if record.name == "judge.correlation"
    ]

    assert len(records) == 1

    payload = json.loads(records[0].getMessage())
    generated_id = payload["request_id"]

    assert str(UUID(generated_id)) == generated_id
    assert generated_id not in values

    _assert_correlation_record(
        caplog, generated_id, 401
    )


def test_correlation_does_not_log_other_routes(
    runtime, caplog
):
    client, _, factory, _, _ = runtime
    caplog.set_level("INFO")

    response = client.get(
        "/health/live",
        headers={
            "X-Request-ID": "health-synthetic-108",
        },
    )

    assert response.status_code == 401

    response = client.post(
        "/internal/v1/static",
        json={},
        headers={
            "X-Request-ID": "static-synthetic-108",
        },
    )

    assert response.status_code == 401
    factory.assert_not_called()

    assert not [
        record for record in caplog.records
        if record.name == "judge.correlation"
    ]
