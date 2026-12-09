"""Local health subset; assessment stays unavailable until implemented."""
import secrets
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response, Security
from fastapi.responses import JSONResponse
from fastapi.security import APIKeyHeader
from pydantic import BaseModel, ConfigDict

from ..config import Settings


class ReadyResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: Literal["ready", "not_ready"]
    deployment_epoch: UUID
    service_instance_id: UUID


def build_health_router(settings: Settings, instance_id: UUID) -> APIRouter:
    header = APIKeyHeader(name="X-Internal-API-Key", auto_error=False)

    def require_key(key: str | None = Security(header)) -> None:
        if key is None or not secrets.compare_digest(
            key.encode("utf-8"), settings.local_service_key.encode("utf-8")
        ):
            raise HTTPException(status_code=401, detail="Unauthorized",
                                headers={"Cache-Control": "no-store"})

    router = APIRouter(dependencies=[Depends(require_key)])

    @router.get("/health/live", response_class=Response)
    def live() -> Response:
        return Response(status_code=200, headers={"Cache-Control": "no-store"})

    @router.get("/health/ready", status_code=503, response_model=ReadyResponse)
    def ready() -> JSONResponse:
        # Do not advertise readiness while assess/reservation/safety are absent.
        body = ReadyResponse(status="not_ready", deployment_epoch=settings.deployment_epoch,
                             service_instance_id=instance_id)
        return JSONResponse(body.model_dump(mode="json"), status_code=503,
                            headers={"Cache-Control": "no-store"})

    return router
