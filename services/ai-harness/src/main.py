"""FastAPI app factory for a local, mock-only Issue #7 prototype."""
from uuid import uuid4

from fastapi import FastAPI

from .api.health_routes import build_health_router
from .config import Settings


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings if settings is not None else Settings.from_env()
    app = FastAPI(title="AI Harness local review", docs_url=None, redoc_url=None,
                  openapi_url=None)
    app.include_router(build_health_router(settings, uuid4()))
    return app
