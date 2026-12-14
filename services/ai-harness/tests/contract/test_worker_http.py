"""Exercise Uvicorn with a real Node HTTP client, no Worker, database or external service."""
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
from threading import Thread
from time import monotonic, sleep
from uuid import uuid4

import pytest
import httpx
import uvicorn

from src.main import create_app


@pytest.mark.parametrize("adapter", ["SCRIPT", "GEMINI"])
def test_node_worker_smoke(tmp_path, monkeypatch, adapter):
    if not os.getenv("TV3_SCHEMA_DIR") or not os.getenv("TV3_SNAPSHOT_VECTORS"):
        pytest.skip("Set TV3_SCHEMA_DIR and TV3_SNAPSHOT_VECTORS to private RC2 paths")
    node = shutil.which("node")
    if not node:
        pytest.skip("Node 24 needed for the Worker simulation")
    here = Path(__file__).parent
    fixtures = here.parent / "fixtures"
    script = json.loads((fixtures / "scoring/scripts.json").read_text(encoding="utf-8"))
    viva = json.loads((fixtures / "viva/high_risk_sum.json").read_text(encoding="utf-8"))
    script["OFFICIAL"].append({"status": "OK", "candidate": viva["questions"]})
    path = tmp_path / "mock.json"
    path.write_text(json.dumps(script), encoding="utf-8")
    monkeypatch.setenv("AI_HARNESS_MOCK_SCRIPT", str(path))
    monkeypatch.setenv("AI_HARNESS_MODE", "MOCK")
    monkeypatch.setenv("AI_HARNESS_MOCK_ADAPTER", adapter)
    monkeypatch.setenv("GEMINI_API_KEY", "ignored-in-tests")
    targets = []
    original = httpx.MockTransport.handle_request

    def observe(transport, request):
        assert request.url.host == "generativelanguage.googleapis.com"
        assert request.headers["x-goog-api-key"] == "test-only"
        body = json.loads(request.content)
        data = json.loads(body["contents"][0]["parts"][0]["text"])
        targets.append(data["target"])
        assert "ignored-in-tests" not in str(body)
        return original(transport, request)

    monkeypatch.setattr(httpx.MockTransport, "handle_request", observe)
    monkeypatch.setattr(httpx.HTTPTransport, "handle_request",
                        lambda *_: pytest.fail("unexpected network request"))
    monkeypatch.setenv("AI_HARNESS_LOCAL_KEY", uuid4().hex)
    monkeypatch.setenv("AI_HARNESS_LOCAL_EPOCH", str(uuid4()))

    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        monkeypatch.setenv("AI_HARNESS_TEST_PORT", str(sock.getsockname()[1]))
        config = uvicorn.Config(create_app(), access_log=False, log_level="error", ws="none")
        server = uvicorn.Server(config)
        thread = Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
        thread.start()
        try:
            timeout = monotonic() + 10
            while thread.is_alive() and not server.started and monotonic() < timeout:
                sleep(0.02)
            assert server.started
            subprocess.run([node, str(here / "mock_worker.mjs")], check=True, timeout=25)
            assert targets == (["style", "feedback", "viva"] if adapter == "GEMINI" else [])
            print("Mock adapter", adapter, "Gemini requests", len(targets))
        finally:
            server.should_exit = True
            thread.join(10)
            assert not thread.is_alive()
