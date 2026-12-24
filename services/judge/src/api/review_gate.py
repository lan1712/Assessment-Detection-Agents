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

            method = scope.get("method")
            path = scope.get("path", "")
            route = None
            if method == "POST" and path in (
                "/internal/v1/judge", "/internal/v1/runs",
            ):
                route = path
            elif method == "GET" and path.startswith("/internal/v1/runs/"):
                suffix = path.removeprefix("/internal/v1/runs/")
                if suffix and "/" not in suffix:
                    route = "/internal/v1/runs/{run_id}"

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

            if route is not None:
                LOGGER.info(
                    json.dumps(
                        {
                            "request_id":
                                _correlation_request_id(
                                    Request(scope)
                                ),
                            "method": method,
                            "route": route,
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
