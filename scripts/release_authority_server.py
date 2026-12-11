"""Server-side flock and immutable version ledger shared by CI and Workbench."""
from __future__ import annotations

import base64
import fcntl
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import zlib

BASE = Path(os.environ.get("MINITV_AUTHORITY_BASE", "/opt/minitv-release"))
VERSION = re.compile(r"^v\d{4}\.\d{2}\.\d{2}\.(\d+)$")


def save(path: Path, value: dict) -> None:
    temporary = path.with_name(path.name + ".next")
    temporary.write_text(json.dumps(value, ensure_ascii=False) + "\n", encoding="utf-8")
    temporary.chmod(0o600)
    os.replace(temporary, path)


def read(path: Path) -> dict:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, ValueError):
        return {}


def status() -> dict:
    with (BASE / "release.lock").open("a+") as stream:
        try:
            fcntl.flock(stream, fcntl.LOCK_EX | fcntl.LOCK_NB)
            fcntl.flock(stream, fcntl.LOCK_UN)
            return {"held": False, "meta": None}
        except BlockingIOError:
            return {"held": True, "meta": read(BASE / "owner.json")}


def serve(token: str) -> None:
    request_path = BASE / "requests" / (token + ".json")
    request = read(request_path)
    state_path = BASE / "requests" / (token + ".state.json")
    stop_path = BASE / "requests" / (token + ".stop")
    deadline = time.monotonic() + min(int(request.get("wait", 60)), 3600)
    with (BASE / "release.lock").open("a+") as stream:
        while True:
            if stop_path.exists():
                save(state_path, {"state": "released"})
                return
            try:
                fcntl.flock(stream, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except BlockingIOError:
                if time.monotonic() >= deadline:
                    save(state_path, {"state": "busy", "holder": read(BASE / "owner.json")})
                    return
                time.sleep(0.2)
        version = None
        try:
            if request.get("reserve", True):
                hint = request["hint"]
                if not VERSION.fullmatch(hint):
                    raise ValueError("Invalid version hint")
                prefix, number = hint.rsplit(".", 1)
                used = [int(path.stem.rsplit(".", 1)[1]) for path in (BASE / "records").glob(prefix + ".*.json") if VERSION.fullmatch(path.stem)]
                version = prefix + "." + str(max([int(number) - 1, *used], default=0) + 1)
                if request.get("fixed"):
                    if version != hint:
                        raise ValueError("Bootstrap version is already allocated")
                    version = hint
                save(BASE / "records" / (version + ".json"), {
                    "version": version, "target": request["meta"]["target"], "status": "allocated",
                    "started_at": request["meta"].get("started_at"), "sha": request.get("sha"),
                })
            owner = {**request["meta"], "version": version or request["meta"].get("version"), "lease_pid": os.getpid()}
            save(BASE / "owner.json", owner)
            save(state_path, {"state": "holding", "version": version})
            expires = time.monotonic() + 7200
            while not stop_path.exists():
                client_pid = request.get("local_pid")
                dead_client = client_pid and not Path(f"/proc/{client_pid}").exists()
                if dead_client or time.monotonic() >= expires:
                    if version:
                        record_path = BASE / "records" / (version + ".json")
                        record = read(record_path)
                        if record.get("status") == "allocated":
                            save(record_path, {**record, "status": "interrupted", "note": "Release process ended before recording completion"})
                    break
                time.sleep(0.2)
            save(state_path, {"state": "released", "version": version})
        except Exception as error:
            save(state_path, {"state": "failed", "error": str(error)})
        finally:
            save(BASE / "owner.json", {})
            fcntl.flock(stream, fcntl.LOCK_UN)


def handle(payload: dict) -> dict:
    BASE.mkdir(parents=True, exist_ok=True, mode=0o755)
    for name in ("requests", "records"):
        (BASE / name).mkdir(exist_ok=True, mode=0o700)
    action = payload["action"]
    if action == "status":
        records = sorted((BASE / "records").glob("*.json"), key=lambda path: path.stat().st_mtime, reverse=True)[:20]
        return {"lock": status(), "records": [{**read(path), "_file": path.name, "_mtime": path.stat().st_mtime} for path in records]}
    token = payload["token"]
    if not re.fullmatch(r"[0-9a-f]{32}", token):
        raise ValueError("Invalid lease token")
    state_path = BASE / "requests" / (token + ".state.json")
    if action == "acquire":
        request_path = BASE / "requests" / (token + ".json")
        if request_path.exists():
            return read(state_path)
        save(request_path, payload)
        save(state_path, {"state": "waiting"})
        environment = {key: value for key, value in os.environ.items() if key != "RUNNER_TRACKING_ID"}
        subprocess.Popen([sys.executable, __file__, "serve", token], start_new_session=True,
                         stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=environment)
    elif action == "record":
        state = read(state_path)
        if state.get("state") != "holding" or state.get("version") != payload["record"]["version"]:
            raise ValueError("Release does not own this version")
        save(BASE / "records" / (state["version"] + ".json"), payload["record"])
    elif action == "release":
        (BASE / "requests" / (token + ".stop")).touch(mode=0o600)
    elif action != "poll":
        raise ValueError("Unknown authority action")
    return read(state_path)


if __name__ == "__main__":
    if sys.argv[1] == "serve":
        serve(sys.argv[2])
    else:
        try:
            if sys.argv[1] == "file":
                payload = json.loads(Path(sys.argv[2]).read_text(encoding="utf-8"))
            else:
                payload = json.loads(zlib.decompress(base64.urlsafe_b64decode(sys.argv[2])))
            print(json.dumps(handle(payload), ensure_ascii=False))
        except Exception as error:
            print(json.dumps({"error": str(error)}))
            sys.exit(1)
