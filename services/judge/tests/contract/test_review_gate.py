import json
import logging
import io

from uuid import UUID

import os
import pytest

if (
    os.environ.get("RUN_RC1_INTEGRATION") != "1"
    or os.environ.get("RUN_HTTP_INTEGRATION") != "1"
):
    pytest.skip(
        "Private HTTP review integration is opt-in",
        allow_module_level=True,
    )

from starlette.testclient import TestClient
from starlette.responses import JSONResponse

from api.review_gate import (
    LOGGER,
    configure_correlation_logger,
    make_review_gate,
)


@pytest.fixture
def record_stream():
    return io.StringIO()


@pytest.fixture
def gate(record_stream):
    calls = []

    old_handlers = LOGGER.handlers[:]
    old_level = LOGGER.level
    old_propagate = LOGGER.propagate

    async def app(scope, receive, send):
        calls.append(scope["path"])

        if scope["path"] not in (
            "/health/live",
            "/health/ready",
        ):
            raise AssertionError(
                "Execution gate was bypassed"
            )

        response = JSONResponse({"status": "ready"})
        await response(scope, receive, send)

    configure_correlation_logger(record_stream)

    client = TestClient(make_review_gate(app))

    try:
        yield client, calls
    finally:
        client.close()

        for handler in LOGGER.handlers:
            handler.close()

        LOGGER.handlers[:] = old_handlers
        LOGGER.setLevel(old_level)
        LOGGER.propagate = old_propagate


def assert_blocked(response):
    assert response.status_code == 503

    assert response.json() == {
        "error": "EXECUTION_DISABLED"
    }


def read_record(record_stream):
    lines = record_stream.getvalue().strip().splitlines()

    assert len(lines) == 1

    record = json.loads(lines[0])

    assert set(record) == {
        "request_id",
        "method",
        "route",
        "status",
    }

    assert record["method"] == "POST"
    assert record["route"] == "/internal/v1/judge"
    assert record["status"] == 503

    return record


def test_fixed_id(gate, record_stream):
    client, calls = gate

    request_id = "be-gate-review-108-001"

    response = client.post(
        "/internal/v1/judge",
        json={},
        headers={"X-Request-ID": request_id},
    )

    assert_blocked(response)

    assert calls == []

    assert read_record(record_stream)["request_id"] == request_id


def test_sensitive_values_not_logged(gate, record_stream):
    client, calls = gate

    secrets = [
        "synthetic-api-key-108",
        "synthetic-source-108",
        "synthetic-input-108",
        "synthetic-answer-108",
        "synthetic-fencing-108",
        "synthetic-private-header-108",
    ]

    response = client.post(
        "/internal/v1/judge",
        headers={
            "X-Request-ID": "be-security-review-108",
            "X-Internal-API-Key": secrets[0],
            "X-Private-Test": secrets[5],
        },
        json={
            "source_code": secrets[1],
            "input": secrets[2],
            "expected_output": secrets[3],
            "fencing_token": secrets[4],
        },
    )

    assert_blocked(response)
    assert calls == []

    record = read_record(record_stream)

    serialized = json.dumps(record)

    for value in secrets:
        assert value not in serialized


@pytest.mark.parametrize(
    "values",
    [
        [],
        [""],
        ["invalid request id"],
        ["x" * 65],
        ["duplicate-one", "duplicate-two"],
    ],
)
def test_invalid_id_fallback(gate, record_stream, values):
    client, calls = gate

    response = client.post(
        "/internal/v1/judge",
        headers=[
            ("X-Request-ID", value)
            for value in values
        ],
        json={},
    )

    assert_blocked(response)
    assert calls == []

    request_id = read_record(record_stream)["request_id"]

    assert str(UUID(request_id)) == request_id
    assert request_id not in values


def test_maximum_valid_id(gate, record_stream):
    client, calls = gate

    request_id = "Aa0._-" + "x" * 58

    assert len(request_id) == 64

    response = client.post(
        "/internal/v1/judge",
        headers={"X-Request-ID": request_id},
        json={},
    )

    assert_blocked(response)
    assert calls == []

    assert read_record(record_stream)["request_id"] == request_id


def test_health_forwarded(gate, record_stream):
    client, calls = gate

    assert client.get("/health/live").status_code == 200

    assert client.get("/health/ready").status_code == 200

    assert calls == [
        "/health/live",
        "/health/ready",
    ]

    assert record_stream.getvalue() == ""


def test_static_still_blocked(gate, record_stream):
    client, calls = gate

    response = client.post(
        "/internal/v1/static",
        json={},
    )

    assert_blocked(response)
    assert calls == []

    assert record_stream.getvalue() == ""


def test_logger_independent_of_root_level(gate, record_stream):
    client, calls = gate

    root = logging.getLogger()
    previous = root.level

    try:
        root.setLevel(logging.WARNING)

        response = client.post(
            "/internal/v1/judge",
            headers={
                "X-Request-ID": "be-info-level-108",
            },
            json={},
        )

        assert_blocked(response)
        assert calls == []

        assert (
            read_record(record_stream)["request_id"]
            == "be-info-level-108"
        )

    finally:
        root.setLevel(previous)


def test_reconfigure_no_duplicate_logs(gate, record_stream):
    client, calls = gate

    configure_correlation_logger(record_stream)
    configure_correlation_logger(record_stream)

    response = client.post(
        "/internal/v1/judge",
        headers={
            "X-Request-ID": "be-single-record-108",
        },
        json={},
    )

    assert_blocked(response)
    assert calls == []

    assert (
        read_record(record_stream)["request_id"]
        == "be-single-record-108"
    )


def test_real_uvicorn_locked_gate():
    import http.client
    import select
    import socket
    import subprocess
    import sys
    import time

    child_code = r'''
import socket
import uvicorn

from api.review_gate import (
    configure_correlation_logger,
    make_review_gate,
)


async def forbidden_app(scope, receive, send):
    if scope["type"] == "lifespan":
        while True:
            message = await receive()
            if message["type"] == "lifespan.startup":
                await send({
                    "type": "lifespan.startup.complete"
                })
            elif message["type"] == "lifespan.shutdown":
                await send({
                    "type": "lifespan.shutdown.complete"
                })
                return

    raise AssertionError("APPLICATION_EXECUTION_FORBIDDEN")


async def forbidden_receive():
    raise AssertionError("REQUEST_BODY_READ_FORBIDDEN")


configure_correlation_logger()

gate = make_review_gate(forbidden_app)


async def guarded_gate(scope, receive, send):
    if scope["type"] == "http":
        await gate(scope, forbidden_receive, send)
    else:
        await gate(scope, receive, send)


with socket.socket(
    socket.AF_INET,
    socket.SOCK_STREAM,
) as sock:

    sock.bind(("127.0.0.1", 0))

    port = sock.getsockname()[1]

    config = uvicorn.Config(
        guarded_gate,
        host="127.0.0.1",
        port=port,
        workers=1,
        access_log=False,
        log_level="warning",
    )

    print("PORT=" + str(port), flush=True)

    uvicorn.Server(config).run(sockets=[sock])
'''

    request_id = "be-uvicorn-review-108-001"

    child = subprocess.Popen(
        [sys.executable, "-B", "-c", child_code],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )

    response_status = None
    response_body = None

    try:
        ready, _, _ = select.select(
            [child.stdout], [], [], 15
        )

        assert ready, "Uvicorn startup timeout"

        line = child.stdout.readline().strip()

        assert line.startswith("PORT="), line

        port = int(line.split("=", 1)[1])

        assert 0 < port < 65536

        for _ in range(100):
            assert child.poll() is None

            try:
                with socket.create_connection(
                    ("127.0.0.1", port),
                    timeout=0.2,
                ):
                    break

            except OSError:
                time.sleep(0.1)

        else:
            raise AssertionError("Listener not ready")

        connection = http.client.HTTPConnection(
            "127.0.0.1",
            port,
            timeout=5,
        )

        try:
            connection.request(
                "POST",
                "/internal/v1/judge",
                body=json.dumps({
                    "source_code": "synthetic-source-108",
                    "input": "synthetic-input-108",
                    "expected_output": "synthetic-answer-108",
                }),
                headers={
                    "Content-Type": "application/json",
                    "X-Request-ID": request_id,
                    "X-Internal-API-Key":
                        "synthetic-key-108",
                    "X-Private-Test":
                        "synthetic-private-header-108",
                },
            )

            response = connection.getresponse()

            response_status = response.status

            response_body = response.read()

        finally:
            connection.close()

    finally:
        if child.poll() is None:
            child.terminate()

        try:
            stdout, stderr = child.communicate(timeout=10)

        except subprocess.TimeoutExpired:
            child.kill()
            stdout, stderr = child.communicate()

    assert response_status == 503

    assert json.loads(response_body) == {
        "error": "EXECUTION_DISABLED"
    }

    lines = stderr.strip().splitlines()

    assert len(lines) == 1, stderr

    record = json.loads(lines[0])

    assert record == {
        "request_id": request_id,
        "method": "POST",
        "route": "/internal/v1/judge",
        "status": 503,
    }

    for sensitive in (
        "synthetic-key-108",
        "synthetic-source-108",
        "synthetic-input-108",
        "synthetic-answer-108",
        "synthetic-private-header-108",
    ):
        assert sensitive not in stderr

    assert "REQUEST_BODY_READ_FORBIDDEN" not in stderr

    assert "APPLICATION_EXECUTION_FORBIDDEN" not in stderr

    print("UVICORN_LOG_LEVEL=warning")
    print("UVICORN_ACCESS_LOG=False")
    print("CORRELATION_LOG_LEVEL=INFO")
    print("HTTP_STATUS=503")
    print("REQUEST_BODY_NOT_READ=PASS")
    print("APPLICATION_NOT_CALLED=PASS")
    print("EXACTLY_ONE_LOG_RECORD=PASS")
    print("SENSITIVE_VALUES_ABSENT=PASS")
    print("ACTUAL_STDERR_RECORD=" + lines[0])
