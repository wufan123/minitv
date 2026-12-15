"""Install the verified develop APK on the test API host inside release.py run."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
from urllib.request import urlopen


def publish(source: Path, directory: Path, build: int, sha: str, api: str) -> None:
    apk = source / "MiniTV-test.apk"
    digest = hashlib.sha256(apk.read_bytes()).hexdigest()
    if (source / "SHA256SUMS").read_text().split() != [digest, apk.name]:
        raise ValueError("APK checksum mismatch")
    name = f"MiniTV-{build}-{digest[:12]}.apk"
    directory.mkdir(mode=0o755, exist_ok=True)
    manifest = directory / "latest.json"
    current = json.loads(manifest.read_text()) if manifest.exists() else None
    if current and current["build"] >= build:
        print("Already serving this build or a newer one")
        return
    data = {"filename": name, "build": build, "version": f"0.1.{build}", "sha256": digest,
            "size": apk.stat().st_size, "commit": sha, "url": f"/v1/downloads/android/{name}"}
    with tempfile.TemporaryDirectory(dir=directory) as temp:
        staged = Path(temp) / name
        shutil.copyfile(apk, staged)
        staged.chmod(0o644)
        staged.replace(directory / name)
        # Only promote after the running API can serve the entire versioned file.
        with urlopen(api + data["url"], timeout=30) as response:
            if response.headers.get_content_type() != "application/vnd.android.package-archive" or \
                    hashlib.sha256(response.read()).hexdigest() != digest:
                raise ValueError("API download did not match the signed APK")
        pending = Path(temp) / "latest.json"
        pending.write_text(json.dumps(data))
        pending.chmod(0o644)
        pending.replace(manifest)
    print(json.dumps(data))


if __name__ == "__main__":
    if not (os.getenv("MINITV_RELEASE_VERSION") and os.getenv("MINITV_RELEASE_TOKEN")
            and os.getenv("MINITV_DEPLOY_LOCAL") == "1" and os.getenv("GITHUB_REF") == "refs/heads/develop"):
        raise SystemExit("Run via release.py on the develop test runner")
    publish(Path(sys.argv[1]), Path("/opt/minitv-test/media/android"),
            int(os.environ["GITHUB_RUN_NUMBER"]), os.environ["GITHUB_SHA"], "http://127.0.0.1:3001")
