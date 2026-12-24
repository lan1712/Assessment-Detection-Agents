"""Execution-disabled HTTP review gate.

Configure the dedicated correlation logger before starting
Uvicorn with make_review_gate(app). The gate must remain
outside the application so blocked requests never enter
the Judge execution path.
"""

import json
import logging
import sys

from starlette.requests import Request

from api.http_app import _correlation_request_id


LOGGER = logging.getLogger("judge.correlation")


def configure_correlation_logger(stream=None):
    handler = logging.StreamHandler(
        sys.stderr if stream is None else stream
    )

    handler.setLevel(logging.INFO)

    handler.setFormatter(
        logging.Formatter("%(message)s")
    )

    LOGGER.handlers[:] = [handler]
    LOGGER.setLevel(logging.INFO)
    LOGGER.propagate = False


def make_review_gate(app):
    async def review_only(scope, receive, send):
        if scope["type"] == "lifespan":
            return await app(scope, receive, send)

        if scope["type"] == "http":
            if (
                scope.get("method") == "GET"
                and scope.get("path") in (
                    "/health/live",
                    "/health/ready",
                )
            ):
                return await app(scope, receive, send)

            is_judge_request = (
                scope.get("method") == "POST"
                and scope.get("path")
                == "/internal/v1/judge"
            )

            await send({
                "type": "http.response.start",
                "status": 503,
                "headers": [
                    (
                        b"content-type",
                        b"application/json",
                    ),
                    (
                        b"cache-control",
                        b"no-store",
                    ),
                ],
            })

            await send({
                "type": "http.response.body",
                "body": b'{"error":"EXECUTION_DISABLED"}',
            })

            if is_judge_request:
                LOGGER.info(
                    json.dumps(
                        {
                            "request_id":
                                _correlation_request_id(
                                    Request(scope)
                                ),
                            "method": "POST",
                            "route": "/internal/v1/judge",
                            "status": 503,
                        },
                        separators=(",", ":"),
                    )
                )

            return

        if scope["type"] == "websocket":
            await send({
                "type": "websocket.close",
                "code": 1008,
            })

            return

        raise RuntimeError("Unsupported ASGI scope")

    return review_only
