"""Opt-in authenticated native IDE run routes."""
import asyncio
import json
import logging
from contextlib import asynccontextmanager
from secrets import compare_digest

from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from api.http_app import (
    _CORRELATION_LOGGER, _correlation_request_id, _read_json,
    BodyTooLargeError, InvalidJSONError, MAX_RESPONSE_BYTES,
)
from execution.runs import RunStore


_STDOUT_SWEEP_INTERVAL_SECONDS = 15
_RETENTION_LOGGER = logging.getLogger("judge.retention")


def _install_stdout_sweep(app, store):
    """One task per explicit IDE app lifespan, independent of HTTP traffic."""
    previous = app.router.lifespan_context

    @asynccontextmanager
    async def lifespan(application):
        async with previous(application) as state:
            stop = asyncio.Event()

            async def sweep_loop():
                while not stop.is_set():
                    try:
                        await asyncio.wait_for(stop.wait(), timeout=_STDOUT_SWEEP_INTERVAL_SECONDS)
                        break
                    except TimeoutError:
                        pass
                    try:
                        await run_in_threadpool(store.sweep_expired_stdout)
                    except Exception:
                        # Do not log stdout, record contents, IDs or credentials.
                        # RunStore blocks fresh admissions until a sweep succeeds.
                        _RETENTION_LOGGER.error("IDE_STDOUT_SWEEP_FAILED")

            task = asyncio.create_task(sweep_loop())
            try:
                yield state
            finally:
                stop.set()
                # Await an ongoing fsync/scan; no detached writer after shutdown.
                await task

    app.router.lifespan_context = lifespan


def install_runs(app, *, api_key, runner, readiness_check, ledger_directory=None,
                 admission=None):
    store = RunStore(runner=runner, readiness_check=readiness_check,
                     ledger_directory=ledger_directory)
    expected = api_key.encode("utf-8")
    if ledger_directory is not None:
        _install_stdout_sweep(app, store)

    async def handle(request, method, route, run_id=None, *, fence=False):
        request_id = _correlation_request_id(request)
        supplied = request.headers.getlist("X-Internal-API-Key")
        try:
            if len(supplied) != 1 or not compare_digest(supplied[0].encode("utf-8"), expected):
                status, body = 401, {"error_code": "UNAUTHORIZED"}
            elif method == "POST":
                payload = await _read_json(request)
                if fence:
                    if type(payload) is not dict or set(payload) != {"mode"}:
                        raise ValueError("Invalid fence fields")
                    status, body = await run_in_threadpool(
                        store.fence_missing, run_id, payload["mode"])
                    if status == 200:
                        # Fence reconciles capacity only; GET owns result retrieval.
                        body = {key: body[key] for key in ("run_id", "mode", "box_status")}
                elif admission is not None and admission(payload) is not True:
                    status, body = 403, {"error_code": "IDE_FIXTURE_NOT_APPROVED"}
                else:
                    status, body = await run_in_threadpool(store.submit, payload)
            else:
                status, body = await run_in_threadpool(store.get, run_id)
        except BodyTooLargeError:
            status, body = 413, {"error_code": "PAYLOAD_TOO_LARGE"}
        except InvalidJSONError:
            status, body = 400, {"error_code": "INVALID_JSON"}
        except (ValueError, TypeError, UnicodeError):
            status, body = 422, {"error_code": "INVALID_REQUEST"}
        except Exception:
            status, body = 503, {"error_code": "JUDGE_UNAVAILABLE"}
        response = JSONResponse(status_code=status, content=body)
        if len(response.body) > MAX_RESPONSE_BYTES:
            status = 503
            response = JSONResponse(status_code=status, content={"error_code": "JUDGE_UNAVAILABLE"})
        _CORRELATION_LOGGER.info(json.dumps({
            "request_id": request_id, "method": method, "route": route, "status": status
        }, separators=(",", ":")))
        return response

    @app.post("/internal/v1/runs")
    async def post_run(request: Request):
        return await handle(request, "POST", "/internal/v1/runs")

    @app.get("/internal/v1/runs/{run_id}")
    async def get_run(run_id: str, request: Request):
        return await handle(request, "GET", "/internal/v1/runs/{run_id}", run_id)

    # Only the explicitly configured private IDE candidate exposes fencing.
    # Legacy QA/review apps retain the original routes and behavior.
    if ledger_directory is not None:
        @app.post("/internal/v1/runs/{run_id}/fence")
        async def fence_run(run_id: str, request: Request):
            return await handle(request, "POST", "/internal/v1/runs/{run_id}/fence",
                                run_id, fence=True)
