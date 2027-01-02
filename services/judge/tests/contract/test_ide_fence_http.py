"""Opt-in synthetic IDE fence HTTP tests; no source execution."""
import multiprocessing
import os
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier, Event
from unittest.mock import patch
from uuid import uuid4

if os.environ.get("RUN_HTTP_INTEGRATION") != "1":
    raise unittest.SkipTest("Private HTTP review integration is opt-in")

from fastapi import FastAPI
from fastapi.testclient import TestClient
from api.runs_http import install_runs
from api.review_gate import make_review_gate


KEY = "synthetic-ide-candidate-key"
HEADERS = {"X-Internal-API-Key": KEY, "X-Request-ID": "ide-fence-test"}
BASE = "/internal/v1/runs"


def row(mode="RUN_CODE"):
    result = dict(run_id=str(uuid4()), mode=mode, language="python",
                  source_code="synthetic marker only")
    if mode == "RUN_CODE":
        result["input"] = "1"
    else:
        result["test_cases"] = [dict(test_case_id=str(uuid4()), input="1", expected_output="1")]
    return result


class Runner:
    def __init__(self, state="RELEASED", action=None):
        self.calls = 0
        self.state = state
        self.action = action

    def run_code(self, request, *, readiness_check):
        raise AssertionError("Legacy execution not permitted in this test")

    def run_ide(self, request, *, readiness_check):
        self.calls += 1
        if self.action:
            self.action()
        if self.state != "RELEASED":
            return None, self.state
        if request["mode"] == "RUN_TEST":
            cases = request["test_cases"]
            return dict(status="DONE", passed=len(cases), total=len(cases),
                        test_results=[dict(test_case_id=c["test_case_id"], verdict="AC")
                                      for c in cases]), self.state
        return dict(status="DONE", output="1\n"), self.state


def app_for(runner, directory=None, admission=None):
    app = FastAPI()
    install_runs(app, api_key=KEY, runner=runner, readiness_check=lambda: True,
                 ledger_directory=directory, admission=admission)
    return app


def fence(client, payload, **kwargs):
    return client.post(BASE + "/" + payload["run_id"] + "/fence",
                       json={"mode": payload["mode"]}, headers=HEADERS, **kwargs)


def expected(payload, state):
    return {"run_id": payload["run_id"], "mode": payload["mode"], "box_status": state}


def fence_in_disconnected_process(directory, payload):
    # The response is intentionally not transferred to the parent (Worker).
    # Process teardown releases the owner lock, as a real Judge restart would.
    with TestClient(app_for(Runner(), directory)) as client:
        response = fence(client, payload)
        assert response.status_code == 200
        assert response.json() == expected(payload, "RELEASED")


class TestIdeFenceHTTP(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)

    def test_idle_lifespan_sweeps_stdout_without_request_and_stops(self):
        import json
        import time
        from pathlib import Path
        from execution.runs import RunStore

        clock = [1000]
        runner = Runner()
        store = RunStore(runner=runner, readiness_check=lambda: True,
                         ledger_directory=self.temp.name,
                         ledger_clock=lambda: clock[0])
        payload = row()
        path = Path(self.temp.name) / (payload["run_id"] + ".json")
        with patch("api.runs_http.RunStore", return_value=store), \
                patch("api.runs_http._STDOUT_SWEEP_INTERVAL_SECONDS", 0.02), \
                patch.object(store, "sweep_expired_stdout",
                             wraps=store.sweep_expired_stdout) as sweep:
            with TestClient(app_for(runner, self.temp.name)) as client:
                self.assertEqual(client.post(BASE, json=payload, headers=HEADERS).status_code, 200)
                before = json.loads(path.read_text())
                self.assertIn("output", before["body"])
                clock[0] += 901
                deadline = time.monotonic() + 3
                # Deliberately no HTTP request while waiting for pruning.
                while time.monotonic() < deadline:
                    after = json.loads(path.read_text())
                    if "output" not in after["body"]:
                        break
                    time.sleep(0.01)
                self.assertNotIn("output", after["body"])
                self.assertEqual(after["digest"], before["digest"])
                self.assertEqual(after["body"]["box_status"], "RELEASED")
                self.assertGreaterEqual(sweep.call_count, 1)
                self.assertEqual(runner.calls, 1)
            stopped = sweep.call_count
            time.sleep(0.08)
            self.assertEqual(sweep.call_count, stopped)

    def test_legacy_http_does_not_start_stdout_sweep(self):
        with patch("api.runs_http._install_stdout_sweep") as installer:
            with TestClient(app_for(Runner())):
                pass
            installer.assert_not_called()

    def test_vm_fixture_gate_blocks_unapproved_payload_without_reservation(self):
        from sandbox.ide_fixture_gate import FixtureGate, fixture_digest
        payload = row()
        runner = Runner()
        gate = FixtureGate([fixture_digest(payload)])
        with TestClient(app_for(runner, self.temp.name, gate)) as client:
            changed = {**payload, "source_code": "not approved"}
            self.assertEqual(client.post(BASE, json=changed, headers=HEADERS).status_code, 403)
            self.assertEqual(client.get(BASE + "/" + payload["run_id"],
                                        headers=HEADERS).status_code, 404)
            self.assertEqual(client.post(BASE, json=payload, headers=HEADERS).status_code, 200)
            self.assertEqual(client.post(BASE, json=payload, headers=HEADERS).status_code, 200)
            self.assertEqual(client.post(BASE, json={**payload, "run_id": str(uuid4())},
                                         headers=HEADERS).status_code, 403)
        self.assertEqual(runner.calls, 1)

    def test_legacy_and_locked_gate_do_not_expose_fence(self):
        payload = row()
        runner = Runner()
        with TestClient(app_for(runner)) as client:
            self.assertEqual(fence(client, payload).status_code, 404)
        client = TestClient(make_review_gate(lambda *_: None))
        self.assertEqual(fence(client, payload).status_code, 503)
        self.assertEqual(runner.calls, 0)

    def test_auth_strict_body_and_wrong_mode(self):
        payload = row("RUN_TEST")
        url = BASE + "/" + payload["run_id"] + "/fence"
        runner = Runner()
        with TestClient(app_for(runner, self.temp.name)) as client:
            for headers in ({}, {"X-Internal-API-Key": "qa114-other-key"},
                            [("X-Internal-API-Key", KEY), ("X-Internal-API-Key", KEY)]):
                self.assertEqual(client.post(url, json={"mode": payload["mode"]},
                                             headers=headers).status_code, 401)
            for body in ({}, [], {"mode": "wrong"}, {"mode": None},
                         {"mode": "RUN_TEST", "extra": 1}):
                self.assertEqual(client.post(url, json=body, headers=HEADERS).status_code, 422)
            self.assertEqual(client.post(url, content='{"mode":"RUN_TEST","mode":"RUN_CODE"}',
                                         headers=HEADERS).status_code, 400)
            self.assertEqual(client.post(BASE + "/not-a-uuid/fence", json={"mode": "RUN_TEST"},
                                         headers=HEADERS).status_code, 422)
            self.assertEqual(client.get(url.removesuffix("/fence"), headers=HEADERS).status_code, 404)
            self.assertEqual(fence(client, payload).json(), expected(payload, "RELEASED"))
            self.assertEqual(fence(client, {**payload, "mode": "RUN_CODE"}).status_code, 409)
            self.assertEqual(fence(client, payload).json(), expected(payload, "RELEASED"))
            self.assertEqual(client.post(BASE, json=payload, headers=HEADERS).status_code, 409)
        self.assertEqual(runner.calls, 0)

    def test_fence_response_lost_then_restart_and_late_post(self):
        payload = row()
        runner = Runner()
        process = multiprocessing.get_context("fork").Process(
            target=fence_in_disconnected_process, args=(self.temp.name, payload))
        process.start()
        process.join(15)
        if process.is_alive():
            process.terminate()
            process.join(5)
            self.fail("Synthetic Judge process did not exit")
        self.assertEqual(process.exitcode, 0)
        process.close()
        # New process owner (the parent) reopens the exact durable ledger.
        with TestClient(app_for(runner, self.temp.name)) as client:
            # A late POST must be rejected even before Worker retries fence.
            self.assertEqual(client.get(BASE + "/" + payload["run_id"], headers=HEADERS).json()["box_status"], "RELEASED")
            self.assertEqual(client.post(BASE, json=payload, headers=HEADERS).status_code, 409)
            self.assertEqual(fence(client, payload).json(), expected(payload, "RELEASED"))
        self.assertEqual(runner.calls, 0)

    def test_post_admitted_fence_does_not_cancel(self):
        payload = row("RUN_TEST")
        entered, proceed = Event(), Event()
        def action():
            entered.set()
            assert proceed.wait(10)
        runner = Runner(action=action)
        with TestClient(app_for(runner, self.temp.name)) as client, ThreadPoolExecutor(1) as executor:
            pending = executor.submit(client.post, BASE, json=payload, headers=HEADERS)
            try:
                self.assertTrue(entered.wait(5))
                response = fence(client, payload)
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json(), expected(payload, "BUSY"))
                self.assertEqual(fence(client, {**payload, "mode": "RUN_CODE"}).status_code, 409)
            finally:
                proceed.set()
            self.assertEqual(pending.result(timeout=10).json()["box_status"], "RELEASED")
            self.assertEqual(fence(client, payload).json(), expected(payload, "RELEASED"))
        self.assertEqual(runner.calls, 1)

    def test_simultaneous_post_and_fence_single_winner(self):
        # Race twice, with both request modes. POST and fence start together;
        # only a durable fence or a single execution claim can win.
        runner = Runner()
        with TestClient(app_for(runner, self.temp.name)) as client, ThreadPoolExecutor(2) as executor:
            for mode in ("RUN_CODE", "RUN_TEST"):
                payload = row(mode)
                barrier = Barrier(2)
                before = runner.calls
                def post():
                    barrier.wait(timeout=5)
                    return client.post(BASE, json=payload, headers=HEADERS)
                def seal():
                    barrier.wait(timeout=5)
                    return fence(client, payload)
                a, b = executor.submit(post), executor.submit(seal)
                submitted, fenced = a.result(timeout=10), b.result(timeout=10)
                self.assertEqual(fenced.status_code, 200)
                self.assertIn(fenced.json()["box_status"], ("BUSY", "RELEASED"))
                if submitted.status_code == 409:
                    self.assertEqual(fenced.json(), expected(payload, "RELEASED"))
                    self.assertEqual(runner.calls, before)
                else:
                    self.assertEqual(submitted.status_code, 200)
                    self.assertEqual(submitted.json()["status"], "DONE")
                    self.assertEqual(runner.calls, before + 1)
                self.assertEqual(fence(client, payload).json(), expected(payload, "RELEASED"))
                replay = client.post(BASE, json=payload, headers=HEADERS)
                self.assertEqual(replay.status_code, submitted.status_code)
                self.assertEqual(runner.calls, before + (submitted.status_code == 200))

    def test_quarantine_and_unknown_never_released_by_fence(self):
        runner = Runner("QUARANTINED")
        with TestClient(app_for(runner, self.temp.name)) as client:
            for state in ("QUARANTINED", "UNKNOWN"):
                runner.state = state
                payload = row()
                self.assertEqual(client.post(BASE, json=payload, headers=HEADERS).json()["box_status"], state)
                self.assertEqual(fence(client, payload).json(), expected(payload, state))
        self.assertEqual(runner.calls, 2)

    def test_storage_failure_does_not_acknowledge_release(self):
        runner = Runner()
        payload = row()
        with TestClient(app_for(runner, self.temp.name)) as client:
            with patch("execution.ide_run_ledger.os.fsync", side_effect=OSError("synthetic failure")):
                self.assertEqual(fence(client, payload).status_code, 503)
            self.assertEqual(fence(client, payload).json(), expected(payload, "RELEASED"))
            self.assertEqual(client.post(BASE, json=payload, headers=HEADERS).status_code, 409)
        self.assertEqual(runner.calls, 0)
