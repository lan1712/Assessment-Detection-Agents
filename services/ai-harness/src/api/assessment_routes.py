"""Authenticated, bounded Worker transport. Never echo requests or provider data in errors."""
import asyncio
import json
import re
from time import monotonic
from uuid import uuid4

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool
from starlette.requests import ClientDisconnect

from ..assessment.runtime import AssessmentRuntime, Rejected
from ..assessment.score_mock import unique_fields
from ..config import Settings
from .health_routes import authenticated

BODY_LIMIT = 4 * 1024 * 1024
RESPONSE_LIMIT = 1024 * 1024


def reject_number(_):
    raise ValueError("only RC2 integer numbers are supported")


async def read_payload(request):
    media = request.headers.get("content-type", "").split(";")[0].strip().lower()
    if media != "application/json" or request.headers.get("content-encoding", "identity") != "identity":
        raise Rejected(422, "INVALID_REQUEST")
    size = request.headers.get("content-length")
    if size is not None:
        if not re.fullmatch(r"[0-9]{1,20}", size):
            raise Rejected(422, "INVALID_REQUEST")
        if int(size) > BODY_LIMIT:
            raise Rejected(413, "REQUEST_TOO_LARGE")
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > BODY_LIMIT:
            raise Rejected(413, "REQUEST_TOO_LARGE")
        data.extend(chunk)
    try:
        payload = json.loads(data.decode("utf-8"), object_pairs_hook=unique_fields,
                             parse_constant=reject_number, parse_float=reject_number)
        # Reject lone surrogate escapes before hashing, including nested string values.
        json.dumps(payload, ensure_ascii=False).encode("utf-8")
        return payload
    except (ValueError, RecursionError):
        raise Rejected(422, "INVALID_JSON") from None


def build_assessment_router(settings: Settings, runtime: AssessmentRuntime | None):
    router = APIRouter()

    @router.post("/internal/v1/assess")
    async def assess(request: Request) -> JSONResponse:
        started = monotonic()
        ids = request.headers.getlist("x-request-id")
        valid = len(ids) == 1 and re.fullmatch(r"[A-Za-z0-9._-]{1,64}", ids[0])
        request_id = ids[0] if valid else uuid4().hex
        headers = {"Cache-Control": "no-store", "X-Request-ID": request_id}
        try:
            if not authenticated(request, settings):
                raise Rejected(401, "UNAUTHORIZED")
            if not valid:
                raise Rejected(422, "INVALID_REQUEST_ID")
            if runtime is None:
                raise Rejected(503, "NOT_READY")
            try:
                async with asyncio.timeout(170):
                    payload = await read_payload(request)
            except TimeoutError:
                raise Rejected(504, "DEADLINE_EXCEEDED") from None
            except ClientDisconnect:
                raise Rejected(422, "INCOMPLETE_BODY") from None
            result = await run_in_threadpool(runtime.assess, payload, request_id, started)
            response = JSONResponse(result, headers=headers)
            if len(response.body) > RESPONSE_LIMIT:
                raise Rejected(503, "RESPONSE_TOO_LARGE")
            return response
        except Rejected as exc:
            body = {"success": False, "error": {"code": exc.code, "request_id": request_id,
                    "message": "Assessment request did not complete.", "retryable": exc.retryable},
                    "attempt": exc.attempt}
            if runtime is not None:
                runtime.check("ai_error", body)
            return JSONResponse(body, status_code=exc.status, headers=headers)

    return router
