from fastapi.testclient import TestClient
from sqlalchemy import text

from app import __version__
from app.api import health


def test_health_endpoint(client: TestClient) -> None:
    response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {
        "status": "healthy",
        "service": "HealthLink Test",
        "environment": "test",
        "version": __version__,
    }
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["x-frame-options"] == "SAMEORIGIN"
    assert response.headers["referrer-policy"] == "same-origin"
    assert response.headers["permissions-policy"] == "geolocation=(self), camera=(), microphone=()"
    assert response.headers["content-security-policy"] == (
        "base-uri 'self'; form-action 'self'; frame-ancestors 'self'"
    )


def test_health_endpoint_allows_configured_frontend_origin(
    client: TestClient,
) -> None:
    response = client.options(
        "/health",
        headers={
            "Origin": "http://localhost:3000",
            "Access-Control-Request-Method": "GET",
        },
    )

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://localhost:3000"
    assert response.headers["access-control-allow-credentials"] == "true"


def test_readiness_requires_a_migrated_database(client, db_session, monkeypatch) -> None:
    monkeypatch.setattr(health, "get_engine", db_session.get_bind)

    # A reachable database without a migration table is still unavailable.
    unavailable = client.get("/api/v1/ready")
    assert unavailable.status_code == 503
    assert unavailable.json() == {"status": "unavailable"}
    assert unavailable.headers["cache-control"] == "no-store"
    assert client.get("/health").status_code == 200

    db_session.execute(text("CREATE TABLE alembic_version (version_num VARCHAR(32))"))
    db_session.commit()
    assert client.get("/api/v1/ready").status_code == 503

    db_session.execute(text("INSERT INTO alembic_version VALUES ('synthetic_revision')"))
    db_session.commit()
    ready = client.get("/api/v1/ready")
    assert ready.status_code == 200
    assert ready.json() == {"status": "ready"}
    assert ready.headers["cache-control"] == "no-store"
