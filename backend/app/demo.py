"""Optional demo login and locally generated sample playback, disabled by default."""

from __future__ import annotations

import hashlib
import json
import os
import re
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse, PlainTextResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db
from app.modules.account import service as account
from app.modules.account.models import User
from app.modules.content.models import Drama, Episode
from app.modules.playback import service as playback

router = APIRouter(tags=["demo"])


def enabled() -> bool:
    return os.environ.get("APP_ENV") == "demo" and os.environ.get("DEMO_MODE") == "1"


def require_demo() -> None:
    if not enabled():
        raise HTTPException(404, "not found")


def _apk_dir() -> Path:
    return Path(os.environ.get("DEMO_MEDIA_DIR", "/media")) / "android"


@router.get("/v1/downloads/android", dependencies=[Depends(require_demo)])
def android_info():
    from fastapi.responses import JSONResponse

    manifest = _apk_dir() / "latest.json"
    data = json.loads(manifest.read_text()) if manifest.is_file() else None
    return JSONResponse(data, headers={"Cache-Control": "no-store"})


@router.api_route("/v1/downloads/android/{filename}", methods=["GET", "HEAD"], dependencies=[Depends(require_demo)])
def android_apk(filename: str) -> FileResponse:
    latest = filename == "latest.apk"
    if latest:
        manifest = _apk_dir() / "latest.json"
        if not manifest.is_file():
            raise HTTPException(404, "no APK yet")
        filename = json.loads(manifest.read_text())["filename"]
    if not re.fullmatch(r"MiniTV-[0-9]+-[a-f0-9]{12}\.apk", filename):
        raise HTTPException(404, "invalid APK name")
    path = _apk_dir() / filename
    if not path.is_file():
        raise HTTPException(404, "APK not found")
    return FileResponse(path, filename=filename, media_type="application/vnd.android.package-archive",
                        headers={"Cache-Control": "no-store" if latest else "public, max-age=31536000, immutable"})


@router.post("/v1/auth/demo", dependencies=[Depends(require_demo)])
def demo_login(request: Request, db: Session = Depends(get_db)) -> dict:
    device = request.headers.get("X-Device-Id", "")
    if not re.fullmatch(r"[A-Za-z0-9_-]{8,100}", device):
        raise HTTPException(400, "valid device identifier required")
    # Never sign into a real email account: demo identities have a reserved domain.
    suffix = hashlib.sha256(device.encode()).hexdigest()[:32]
    email = f"demo-{suffix}@example.invalid"
    # Serialize first-use requests from the same browser to avoid duplicate accounts.
    from sqlalchemy import text
    db.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": int(suffix[:15], 16)})
    user = db.scalar(select(User).where(User.email == email))
    if user is None:
        user = account._new_user(db, email=email, display_name="体验用户")
        db.commit()
    return {"token": account._issue_session(user), "demo": True}


def check_media_signature(path: str, token: str, expires: int, gen: int, secret: bytes) -> None:
    if not playback.verify_token(path, expires, token, gen, secret):
        raise HTTPException(403, "invalid or expired playback token")


@router.get("/videos/{video_id}/", dependencies=[Depends(require_demo)])
def sample_video(video_id: str, token: str = "", expires: int = 0, gen: int = 0,
                 db: Session = Depends(get_db)) -> FileResponse:
    if not re.fullmatch(r"demo-[1-3]-[1-3]|[0-9a-f]{32}", video_id):
        raise HTTPException(404, "sample not found")
    check_media_signature(f"/videos/{video_id}/", token, expires, gen, playback.video_secret())
    episode = db.scalar(select(Episode).where(Episode.bunny_video_id == video_id))
    drama = db.get(Drama, episode.drama_id) if episode else None
    if (not episode or not drama or episode.status != "published" or drama.status != "published"
            or gen != playback.generation(episode.id)):
        raise HTTPException(403, "sample unavailable")
    directory = Path(os.environ.get("DEMO_MEDIA_DIR", "/media"))
    if video_id.startswith("demo-"):
        filename = f"sample-{video_id.split('-')[1]}.mp4"
    else:
        alias_file = directory / "aliases.json"
        aliases = json.loads(alias_file.read_text()) if alias_file.is_file() else {}
        filename = aliases.get(video_id, "")
        if not isinstance(filename, str) or not re.fullmatch(r"sample-[1-3]\.mp4", filename):
            raise HTTPException(404, "sample mapping missing")
    sample = directory / filename
    if not sample.is_file():
        raise HTTPException(404, "sample file missing")
    return FileResponse(sample, media_type="video/mp4", headers={"Cache-Control": "private, no-store"})


@router.get("/images/subs/{episode_id}/", dependencies=[Depends(require_demo)])
def sample_subtitles(episode_id: int, token: str = "", expires: int = 0, gen: int = 0) -> PlainTextResponse:
    check_media_signature(f"/images/subs/{episode_id}/", token, expires, gen, playback.image_secret())
    return PlainTextResponse("WEBVTT\n\n00:00:00.000 --> 00:00:15.000\nMiniTV 演示样片 / Demo sample\n",
                             media_type="text/vtt")
