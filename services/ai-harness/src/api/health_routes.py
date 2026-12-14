"""Authenticated health and identity of one local mock process."""
import secrets
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict

from ..config import Settings


class ReadyResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: Literal["ready", "not_ready"]
    deployment_epoch: UUID
    service_instance_id: UUID


def authenticated(request: Request, settings: Settings) -> bool:
    keys = request.headers.getlist("x-internal-api-key")
    return len(keys) == 1 and secrets.compare_digest(
        keys[0].encode("utf-8"), settings.local_service_key.encode("utf-8")
    )


def build_health_router(settings: Settings, instance_id: UUID, *, enabled: bool) -> APIRouter:
    def require_key(request: Request) -> None:
        if not authenticated(request, settings):
            raise HTTPException(status_code=401, detail="Unauthorized",
                                headers={"Cache-Control": "no-store"})

    router = APIRouter(dependencies=[Depends(require_key)])

    @router.get("/health/live", response_class=Response)
    def live() -> Response:
        return Response(status_code=200, headers={"Cache-Control": "no-store"})

    @router.get("/health/ready", response_model=ReadyResponse)
    def ready() -> JSONResponse:
        body = ReadyResponse(status="ready" if enabled else "not_ready",
                             deployment_epoch=settings.deployment_epoch,
                             service_instance_id=instance_id)
        return JSONResponse(body.model_dump(mode="json"), status_code=200 if enabled else 503,
                            headers={"Cache-Control": "no-store"})

    return router
