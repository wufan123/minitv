"""Client for the shared server release authority; called only by release.py."""
from __future__ import annotations

import base64
import json
import os
from pathlib import Path
import secrets
import subprocess
import tempfile
import time
import zlib

SERVER_SCRIPT = "/opt/minitv-release/release_authority_server.py"


def enabled(repo: Path) -> bool:
    return (repo / "deploy" / "ci" / "authority.json").is_file()


def request(payload: dict) -> dict:
    encoded = base64.urlsafe_b64encode(zlib.compress(json.dumps(payload).encode())).decode()
    if os.environ.get("MINITV_DEPLOY_LOCAL") == "1":
        result = subprocess.run(["python3", SERVER_SCRIPT, "request", encoded], capture_output=True, text=True, timeout=20)
        if result.returncode:
            raise RuntimeError(result.stderr or result.stdout)
        return json.loads(result.stdout)
    from deploy_workbench_test import call
    if len(encoded) < 15000:
        result = call("exec", "-c", f"python3 {SERVER_SCRIPT} request {encoded}", "--timeout", "20")
    else:
        with tempfile.NamedTemporaryFile(mode="w", suffix=".json", delete=False, encoding="utf-8") as stream:
            json.dump(payload, stream)
            path = Path(stream.name)
        try:
            destination = "/opt/minitv-release/requests/" + secrets.token_hex(16) + ".payload.json"
            call("upload", str(path), destination)
            result = call("exec", "-c", f"python3 {SERVER_SCRIPT} file {destination}", "--timeout", "20")
        finally:
            path.unlink(missing_ok=True)
    return json.loads(result["stdout"])


class AuthorityBusy(Exception):
    def __init__(self, holder: dict):
        self.holder = holder


class ReleaseAuthority:
    def __init__(self, wait: int, meta: dict, token: str | None = None):
        self.wait = wait
        self.meta = meta
        self.token = token or secrets.token_hex(16)
        self.version: str | None = None

    def acquire(self, hint: str, fixed: bool = False) -> None:
        payload = {"action": "acquire", "token": self.token, "wait": self.wait,
                   "meta": self.meta, "hint": hint, "fixed": fixed,
                   "reserve": self.meta["target"] != "r2-rollback"}
        if os.environ.get("MINITV_DEPLOY_LOCAL") == "1":
            payload["local_pid"] = os.getpid()
        state = request(payload)
        deadline = time.monotonic() + self.wait + 10
        announced = False
        while state.get("state") == "waiting":
            if not announced:
                print("Waiting for the shared server release lock", flush=True)
                announced = True
            if time.monotonic() > deadline:
                self.release()
                raise AuthorityBusy({"target": "server authority"})
            time.sleep(1)
            state = request({"action": "poll", "token": self.token})
        if state.get("state") == "busy":
            raise AuthorityBusy(state.get("holder", {}))
        if state.get("state") != "holding":
            raise RuntimeError(state.get("error", "Unable to acquire shared server release lock"))
        self.version = state.get("version")

    def record(self, record: dict) -> None:
        self._retry({"action": "record", "token": self.token, "record": record})

    def release(self) -> None:
        self._retry({"action": "release", "token": self.token})

    def _retry(self, payload: dict) -> dict:
        for attempt in range(3):
            try:
                return request(payload)
            except Exception:
                if attempt == 2:
                    raise
                time.sleep(1)
        raise RuntimeError("Authority request failed")


def server_status() -> dict:
    try:
        return request({"action": "status"})
    except Exception as error:
        return {"error": str(error)[-500:]}
