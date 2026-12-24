"""Local-only HTTP Mock integration for the private RC1 contract."""

import json
import logging
import re

from secrets import compare_digest
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from mocks.mock_judge import create_technical_error

from api.boundary import LocalIntegration, ResponseContractError
from api.contract import RC1Contract, ContractValidationError
from api.integration import (
    JudgeTechnicalError,
    RequestValidationError,
    StaticTechnicalError,
)


_CORRELATION_LOGGER = logging.getLogger(
    "judge.correlation"
)

_REQUEST_ID_PATTERN = re.compile(
    r"[A-Za-z0-9._-]{1,64}"
)


def _correlation_request_id(request: Request):
    values = request.headers.getlist("X-Request-ID")

    if (
        len(values) == 1
        and _REQUEST_ID_PATTERN.fullmatch(values[0])
    ):
        return values[0]

    return str(uuid4())


MAX_BODY_BYTES = 4 * 1024 * 1024
MAX_RESPONSE_BYTES = 1024 * 1024


class BodyTooLargeError(ValueError):
    """The HTTP request body exceeds the local limit."""


class InvalidJSONError(ValueError):
    """The HTTP request body is not valid JSON."""


def _reject_json_constant(value):
    raise InvalidJSONError("Invalid JSON constant")


def _unique_object(pairs):
    result = {}

    for key, value in pairs:
        if key in result:
            raise InvalidJSONError("Duplicate JSON field")

        result[key] = value

    return result


async def _read_json(request: Request):
    body = bytearray()

    async for chunk in request.stream():
        if len(body) + len(chunk) > MAX_BODY_BYTES:
            raise BodyTooLargeError(
                "Request body exceeds local limit"
            )

        body.extend(chunk)

    try:
        return json.loads(
            body.decode("utf-8"),
            parse_constant=_reject_json_constant,
            object_pairs_hook=_unique_object,
        )
    except (
        UnicodeDecodeError,
        json.JSONDecodeError,
        RecursionError,
        ValueError,
    ):
        raise InvalidJSONError(
            "Malformed JSON request"
        ) from None


def create_app(
    *,
    contract: RC1Contract,
    api_key: str,
    mock_verdict: str = "AC",
    integration=None,
    readiness_check=None,
) -> FastAPI:
    """Create a local Mock application."""

    if not isinstance(api_key, str) or not api_key.strip():
        raise ValueError("A local API key is required")

    if mock_verdict not in ("AC", "WA", "CE"):
        raise ValueError("Unsupported Mock verdict")

    expected_key = api_key.encode("utf-8")

    app = FastAPI(
        title="Judge Static Local Mock",
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
        debug=False,
    )

    app.state.integration = (
        LocalIntegration(contract)
        if integration is None
        else integration
    )

    def error_response(
        status,
        code,
        message,
        request_id,
        retryable=False,
    ):
        payload = {
            "success": False,
            "error": {
                "code": code,
                "message": message,
                "retryable": retryable,
            },
            "request_id": request_id,
        }

        contract.validate("Error", payload)

        return JSONResponse(
            status_code=status,
            content=payload,
        )

    def authenticated(request):
        supplied = request.headers.getlist(
            "X-Internal-API-Key"
        )

        if len(supplied) != 1:
            return False

        return compare_digest(
            supplied[0].encode("utf-8"),
            expected_key,
        )

    def unauthorized(request_id):
        return error_response(
            401,
            "UNAUTHORIZED",
            "Invalid or missing service credentials",
            request_id,
        )

    async def process(request, operation):
        request_id = str(uuid4())

        if not authenticated(request):
            return unauthorized(request_id)

        try:
            payload = await _read_json(request)

        except BodyTooLargeError:
            return error_response(
                413,
                "PAYLOAD_TOO_LARGE",
                "Request body exceeds local limit",
                request_id,
            )

        except InvalidJSONError:
            return error_response(
                400,
                "INVALID_JSON",
                "Malformed JSON request",
                request_id,
            )

        except Exception:
            return error_response(
                500,
                "INTERNAL_ERROR",
                "Internal service error",
                request_id,
            )

        try:
            service = app.state.integration

            if operation == "judge":
                result = await run_in_threadpool(
                    service.judge,
                    payload,
                    verdict=mock_verdict,
                )
            else:
                result = await run_in_threadpool(
                    service.static,
                    payload,
                )

            response = JSONResponse(
                status_code=200,
                content=result,
            )

            if len(response.body) > MAX_RESPONSE_BYTES:
                raise ResponseContractError(
                    "Service response exceeds byte limit"
                )

            return response

        except ResponseContractError:
            return error_response(
                500,
                "INVALID_SERVICE_RESPONSE",
                "Service response validation failed",
                request_id,
            )

        except JudgeTechnicalError as exc:
            if integration is not None:
                return error_response(
                    503,
                    "JUDGE_UNAVAILABLE",
                    "Native Judge is unavailable",
                    request_id,
                    retryable=exc.retryable,
                )

            status, payload = create_technical_error(
                request_id
            )

            contract.validate("Error", payload)

            return JSONResponse(
                status_code=status,
                content=payload,
            )

        except StaticTechnicalError:
            return error_response(
                503,
                "STATIC_UNAVAILABLE",
                "Static analysis is unavailable",
                request_id,
                retryable=True,
            )

        except ContractValidationError:
            return error_response(
                422,
                "INVALID_REQUEST",
                "Request validation failed",
                request_id,
            )

        except RequestValidationError:
            return error_response(
                422,
                "INVALID_REQUEST",
                "Request validation failed",
                request_id,
            )

        except Exception:
            return error_response(
                500,
                "INTERNAL_ERROR",
                "Internal service error",
                request_id,
            )

    @app.post("/internal/v1/judge")
    async def judge(request: Request):
        correlation_id = _correlation_request_id(request)

        response = await process(request, "judge")

        _CORRELATION_LOGGER.info(
            json.dumps(
                {
                    "request_id": correlation_id,
                    "method": "POST",
                    "route": "/internal/v1/judge",
                    "status": response.status_code,
                },
                separators=(",", ":"),
            )
        )

        return response

    @app.post("/internal/v1/static")
    async def static(request: Request):
        return await process(request, "static")

    def health(request, status):
        request_id = str(uuid4())

        if not authenticated(request):
            return unauthorized(request_id)

        payload = {"status": status}

        contract.validate("Health", payload)

        return JSONResponse(
            status_code=200,
            content=payload,
        )

    @app.get("/health/live")
    async def live(request: Request):
        return health(request, "live")

    @app.get("/health/ready")
    async def ready(request: Request):
        if readiness_check is None:
            return health(request, "ready")

        request_id = str(uuid4())

        if not authenticated(request):
            return unauthorized(request_id)

        try:
            available = await run_in_threadpool(
                readiness_check
            )
        except Exception:
            available = False

        if available is not True:
            return error_response(
                503,
                "JUDGE_UNAVAILABLE",
                "Judge is not ready",
                request_id,
                retryable=False,
            )

        return health(request, "ready")

    return app
