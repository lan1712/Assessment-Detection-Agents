from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from src.config import Settings
from src.main import create_app


@pytest.fixture
def context():
    # Generated test-only key; never a real provider credential.
    key = uuid4().hex
    epoch = uuid4()
    app = create_app(Settings(local_service_key=key, deployment_epoch=epoch))
    with TestClient(app) as client:
        yield client, {"X-Internal-API-Key": key}, epoch


def test_authenticated_liveness(context):
    client, headers, _ = context
    assert client.get("/health/live", headers=headers).status_code == 200


def test_readiness_is_not_ready_and_has_stable_identity(context):
    client, headers, epoch = context
    response = client.get("/health/ready", headers=headers)
    assert response.status_code == 503
    body = response.json()
    assert set(body) == {"status", "deployment_epoch", "service_instance_id"}
    assert body["status"] == "not_ready"
    assert body["deployment_epoch"] == str(epoch)
    assert client.get("/health/ready", headers=headers).json() == body


@pytest.mark.parametrize("path", ["/health/live", "/health/ready"])
def test_health_requires_correct_internal_key(context, path):
    client, _, _ = context
    assert client.get(path).status_code == 401
    assert client.get(path, headers={"X-Internal-API-Key": "wrong"}).status_code == 401


def test_unconfigured_assessment_and_private_docs(context):
    client, headers, _ = context
    assert client.post("/internal/v1/assess", headers={**headers, "X-Request-ID": "test"}).status_code == 503
    assert client.get("/docs").status_code == 404
    assert client.get("/openapi.json").status_code == 404


def test_live_mode_rejected():
    with pytest.raises(ValueError, match="LIVE_DISABLED"):
        Settings(local_service_key=uuid4().hex, deployment_epoch=uuid4(), mode="LIVE")


def test_missing_local_key_rejected():
    with pytest.raises(ValueError):
        Settings(local_service_key="", deployment_epoch=uuid4())


def test_factory_requires_explicit_local_epoch_and_key(monkeypatch):
    monkeypatch.delenv("AI_HARNESS_LOCAL_KEY", raising=False)
    monkeypatch.delenv("AI_HARNESS_LOCAL_EPOCH", raising=False)
    monkeypatch.delenv("AI_HARNESS_MODE", raising=False)
    with pytest.raises(ValueError, match="local key and epoch required"):
        create_app()
