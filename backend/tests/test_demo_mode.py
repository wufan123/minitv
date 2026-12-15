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


def test_android_download_only_serves_published_packages(monkeypatch, tmp_path):
    import json

    monkeypatch.setenv("APP_ENV", "demo")
    monkeypatch.setenv("DEMO_MODE", "1")
    monkeypatch.setenv("DEMO_MEDIA_DIR", str(tmp_path))
    endpoint = "/v1/downloads/android"
    with TestClient(app) as client:
        assert client.get(endpoint).json() is None
        assert client.get(endpoint + "/latest.apk").status_code == 404
        folder = tmp_path / "android"
        folder.mkdir()
        name = "MiniTV-12-abcdef123456.apk"
        (folder / name).write_bytes(b"test-package")
        (folder / "latest.json").write_text(json.dumps({"filename": name}))
        assert client.get(endpoint).json()["filename"] == name
        assert client.get(endpoint + "/latest.json").status_code == 404
        for file in (name, "latest.apk"):
            response = client.get(endpoint + "/" + file)
            assert response.content == b"test-package"
            assert "attachment" in response.headers["content-disposition"]
            assert response.headers["content-type"] == "application/vnd.android.package-archive"
        monkeypatch.setenv("APP_ENV", "production")
        assert client.get(endpoint + "/" + name).status_code == 404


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
