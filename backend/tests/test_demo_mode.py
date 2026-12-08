import time

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.main import app
from app.db import get_db
from app.demo import check_media_signature
from app.modules.playback import service as playback


def test_demo_endpoints_are_disabled_outside_demo(monkeypatch):
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("DEMO_MODE", "1")
    app.dependency_overrides[get_db] = lambda: None
    try:
        with TestClient(app) as client:
            assert client.post("/v1/auth/demo").status_code == 404
            assert client.get("/videos/demo-1-1/").status_code == 404
    finally:
        app.dependency_overrides.pop(get_db, None)


def test_demo_login_requires_a_valid_device(monkeypatch):
    monkeypatch.setenv("APP_ENV", "demo")
    monkeypatch.setenv("DEMO_MODE", "1")
    app.dependency_overrides[get_db] = lambda: None
    try:
        with TestClient(app) as client:
            assert client.post("/v1/auth/demo").status_code == 400
    finally:
        app.dependency_overrides.pop(get_db, None)


def test_media_signature_cannot_be_forged_or_reused_after_expiry():
    secret = b"test-demo-token"
    with pytest.raises(HTTPException) as rejected:
        check_media_signature("/videos/demo-1-1/", "forged", int(time.time()) + 60, 0, secret)
    assert rejected.value.status_code == 403
    with pytest.raises(HTTPException):
        check_media_signature("/videos/demo-1-1/", "expired", 0, 0, secret)
