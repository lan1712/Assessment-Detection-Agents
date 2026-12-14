"""FastAPI app factory for the local, single-process Mock AI Harness."""
from uuid import uuid4

from fastapi import FastAPI

from .api.health_routes import build_health_router
from .api.assessment_routes import build_assessment_router
from .assessment.runtime import AssessmentRuntime
from .config import Settings


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings if settings is not None else Settings.from_env()
    app = FastAPI(title="AI Harness local review", docs_url=None, redoc_url=None,
                  openapi_url=None)
    instance = uuid4()
    runtime = AssessmentRuntime.load(settings, instance)
    app.include_router(build_health_router(settings, instance, enabled=runtime is not None))
    app.include_router(build_assessment_router(settings, runtime))
    return app
