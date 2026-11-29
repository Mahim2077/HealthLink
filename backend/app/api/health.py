from fastapi import APIRouter, Request, Response, status
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.core.config import Settings
from app.db.session import get_engine


router = APIRouter(tags=["system"])


class HealthResponse(BaseModel):
    status: str
    service: str
    environment: str
    version: str


@router.get("/health", response_model=HealthResponse)
def health_check(request: Request) -> HealthResponse:
    """Return process health without requiring a database connection."""

    settings: Settings = request.app.state.settings
    return HealthResponse(
        status="healthy",
        service=settings.app_name,
        environment=settings.app_env,
        version=request.app.version,
    )


@router.get("/api/v1/ready")
def readiness_check(response: Response) -> dict[str, str]:
    """Check the runtime database without reading application records."""
    response.headers["Cache-Control"] = "no-store"
    try:
        with get_engine().connect() as connection:
            migrated = connection.execute(text("SELECT 1 FROM alembic_version LIMIT 1")).scalar()
    except (RuntimeError, SQLAlchemyError):
        migrated = None
    if migrated != 1:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
        return {"status": "unavailable"}
    return {"status": "ready"}
