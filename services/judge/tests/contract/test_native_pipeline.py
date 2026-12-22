"""Synthetic full pipeline integration.

Only OS operations and lifecycle ownership are mocked.
No real submission execution or security gate claim.
"""

import os
import hashlib

from types import SimpleNamespace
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

import sandbox.native_runtime_factory as factory_module


KEY = "synthetic-pipeline-key"


def make_request(language):
    source = (
        "int main() {}"
        if language == "cpp"
        else "print(input())"
    )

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
        "language": language,
        "source_code": source,
        "resource_profile": f"{language}-v1",
        "deployment_epoch": str(uuid4()),
        "test_cases": [
            {
                "test_case_id": str(uuid4()),
                "input": value,
                "expected_output": value,
                "weight": "1.00",
            }
            for value in ("1", "2", "3")
        ],
    }


def evidence(stdout=b""):
    return SimpleNamespace(
        returncode=0,
        stdout=stdout,
        metadata=(
            b"time:0.010\n"
            b"time-wall:0.012\n"
            b"cg-mem:2048\n"
            b"exitcode:0\n"
        ),
        stdout_overflow=False,
        stderr_overflow=False,
        capture_complete=True,
    )


@pytest.fixture
def pipeline(monkeypatch):
    guard = MagicMock()
    operations = MagicMock()

    operations.execute.side_effect = [
        evidence(),
        evidence(b"1\n"),
        evidence(b"2\n"),
        evidence(b"3\n"),
    ]

    operations.extract_artifact.return_value = (
        b"synthetic-compiled-artifact"
    )

    monkeypatch.setattr(
        factory_module,
        "NativeLinuxOperations",
        MagicMock(return_value=operations),
    )

    factory = factory_module.NativeRuntimeFactory(
        guard_factory=lambda: guard,
        verifier_factory=MagicMock(),
        inode_limit=1024,
    )

    runner = TestRunner(
        backend_factory=factory,
        judge_version="synthetic-pipeline",
        compiler_versions={
            "cpp": "synthetic-cpp",
            "python": "synthetic-python",
        },
        isolate_version="synthetic-isolate",
    )

    contract = RC1Contract(
        os.environ["JUDGE_RC1_SCHEMA"]
    )

    app = create_native_app(
        contract=contract,
        api_key=KEY,
        runner=runner,
        readiness_check=lambda: True,
    )

    return (
        TestClient(app),
        operations,
        guard,
        contract,
    )


def submit(client, language):
    return client.post(
        "/internal/v1/judge",
        json=make_request(language),
        headers={
            "X-Internal-API-Key": KEY,
        },
    )


@pytest.mark.parametrize("language", [
    "cpp", "python",
])
def test_full_pipeline(pipeline, language):
    client, ops, guard, contract = pipeline

    response = submit(client, language)

    assert response.status_code == 200

    body = response.json()

    contract.validate("JudgeResponse", body)

    data = body["data"]

    assert data["overall_verdict"] == "AC"
    assert data["passed_tests"] == 3
    assert data["passed_weight"] == "3.00"

    assert ops.execute.call_count == 4
    assert ops.initialize.call_count == 4
    assert ops.verify_empty_cgroup.call_count == 4
    assert ops.cleanup.call_count == 4
    assert ops.verify_clean.call_count == 4

    calls = ops.execute.call_args_list

    assert [
        call.kwargs["phase"]
        for call in calls
    ] == [
        "prepare", "run", "run", "run",
    ]

    assert [
        call.kwargs["stdin"]
        for call in calls
    ] == [
        b"", b"1", b"2", b"3",
    ]

    if language == "cpp":
        ops.extract_artifact.assert_called_once()

        for call in ops.stage.call_args_list[1:]:
            assert call.kwargs["source"] is None
            assert call.kwargs["artifact"] == (
                b"synthetic-compiled-artifact"
            )

    else:
        ops.extract_artifact.assert_not_called()

        for call in ops.stage.call_args_list:
            assert call.kwargs["source"] == (
                b"print(input())"
            )
            assert call.kwargs["artifact"] is None

    guard.acquire.assert_called_once()
    guard.release.assert_called_once()
    guard.quarantine.assert_not_called()


def test_quota_failure_blocks_execution(pipeline):
    client, ops, guard, contract = pipeline

    ops.verify_quota.side_effect = RuntimeError(
        "Synthetic quota failure"
    )

    response = submit(client, "python")

    assert response.status_code == 503

    body = response.json()

    contract.validate("Error", body)

    assert body["success"] is False
    assert "data" not in body

    ops.stage.assert_not_called()
    ops.execute.assert_not_called()

    guard.quarantine.assert_called_once()
    guard.release.assert_not_called()


def test_cleanup_failure_discards_evidence(pipeline):
    client, ops, guard, contract = pipeline

    ops.cleanup.side_effect = [
        None,
        RuntimeError("Synthetic cleanup failure"),
    ]

    response = submit(client, "cpp")

    assert response.status_code == 503

    body = response.json()

    contract.validate("Error", body)

    assert body["success"] is False
    assert "data" not in body

    assert ops.execute.call_count == 2

    guard.quarantine.assert_called_once()
    guard.release.assert_not_called()
