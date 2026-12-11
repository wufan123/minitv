"""Native Bunny callbacks: authentication and status handling without a DB."""

import asyncio
import hashlib
import hmac
import json
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from fastapi import HTTPException
from starlette.requests import Request

from app.modules import public_flow
from app.modules.common import bunny
from app.modules.content.upload_service import apply_callback, sign_callback


def invoke(body, headers, db=None):
    async def receive():
        return {"type": "http.request", "body": body, "more_body": False}

    request = Request({"type": "http", "headers": [
        (name.lower().encode(), value.encode()) for name, value in headers.items()
    ]}, receive)
    return asyncio.run(public_flow.bunny_callback(request, db=db))


def native_headers(body):
    return {
        "X-BunnyStream-Signature-Version": "v1",
        "X-BunnyStream-Signature-Algorithm": "hmac-sha256",
        "X-BunnyStream-Signature": hmac.new(b"readonly-key", body, hashlib.sha256).hexdigest(),
    }


@pytest.fixture
def native(monkeypatch):
    monkeypatch.setenv("BUNNY_MODE", "real")
    monkeypatch.setenv("BUNNY_STREAM_LIBRARY_ID", "123")
    monkeypatch.setenv("BUNNY_STREAM_READONLY_API_KEY", "readonly-key")
    monkeypatch.setenv("BUNNY_CALLBACK_SECRET", "internal-secret")
    handler = Mock(return_value={"status": "in_review"})
    monkeypatch.setattr(public_flow, "apply_callback", handler)
    return handler


@pytest.mark.parametrize("status,outcome", [(3, "finished"), (4, "finished"), (5, "failed"), (8, "failed")])
def test_native_terminal_statuses(native, status, outcome):
    body = json.dumps({"VideoLibraryId": 123, "VideoGuid": "video", "Status": status}).encode()
    assert invoke(body, native_headers(body)) == {"status": "in_review"}
    assert native.call_args.kwargs["outcome"] == outcome
    assert native.call_args.kwargs["signature"] == sign_callback(body)


@pytest.mark.parametrize("status", [0, 1, 2, 6, 7, 9, 10, 11, 12, 13, 32, 33])
def test_non_readiness_events_do_not_fail_video(native, status):
    body = json.dumps({"VideoLibraryId": 123, "VideoGuid": "video", "Status": status}).encode()
    assert invoke(body, native_headers(body)) == {"ignored": True, "status": status}
    native.assert_not_called()


@pytest.mark.parametrize("change", ["body", "version", "algorithm", "legacy"])
def test_native_authentication_fails_closed(native, change):
    body = b'{"VideoLibraryId":123,"VideoGuid":"video","Status":3}'
    headers = native_headers(body)
    if change == "body":
        body += b" "
    elif change == "legacy":
        headers = {"X-Bunny-Signature": sign_callback(body)}
    else:
        headers[f"X-BunnyStream-Signature-{change.title()}"] = "invalid"
    with pytest.raises(HTTPException) as error:
        invoke(body, headers)
    assert error.value.status_code == 401
    native.assert_not_called()


def test_wrong_library_is_rejected(native):
    body = b'{"VideoLibraryId":456,"VideoGuid":"video","Status":3}'
    with pytest.raises(HTTPException) as error:
        invoke(body, native_headers(body))
    assert error.value.status_code == 400
    native.assert_not_called()


def test_missing_readonly_key_is_unavailable(native, monkeypatch):
    monkeypatch.delenv("BUNNY_STREAM_READONLY_API_KEY")
    body = b'{}'
    with pytest.raises(HTTPException) as error:
        invoke(body, native_headers(body))
    assert error.value.status_code == 503


def test_replaced_video_callback_cannot_change_new_upload(monkeypatch):
    monkeypatch.setenv("BUNNY_CALLBACK_SECRET", "internal-secret")
    db = Mock()
    db.scalar.return_value = SimpleNamespace(episode_id=1, status="created")
    db.get.return_value = SimpleNamespace(bunny_video_id="new-video", status="transcoding")
    body = b'{"video_id":"old-video","status":"finished"}'
    result = apply_callback(db, body=body, signature=sign_callback(body), video_id="old-video", outcome="finished")
    assert result["reason"] == "replaced video"
    db.commit.assert_not_called()


def test_fake_callback_keeps_legacy_contract(monkeypatch):
    monkeypatch.setenv("BUNNY_MODE", "fake")
    handler = Mock(return_value={"status": "in_review"})
    monkeypatch.setattr(public_flow, "apply_callback", handler)
    body = b'{"video_id":"video","status":"finished"}'
    invoke(body, {"X-Bunny-Signature": sign_callback(body)})
    assert handler.call_args.kwargs["signature"] == sign_callback(body)


@pytest.mark.parametrize("video_id", ["demo-1-1", "a" * 32])
def test_existing_demo_samples_stay_local_in_real_mode(monkeypatch, video_id):
    monkeypatch.setenv("BUNNY_MODE", "real")
    monkeypatch.setenv("APP_ENV", "demo")
    monkeypatch.setenv("DEMO_MODE", "1")
    assert not bunny.uses_stream_video(video_id)
    assert bunny.uses_stream_video("657bb740-a71b-4529-a012-528021c31a92")
    monkeypatch.setenv("APP_ENV", "production")
    assert bunny.uses_stream_video(video_id)
