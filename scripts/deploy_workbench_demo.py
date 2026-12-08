"""Deploy the demo using Workbench; invoke only inside scripts/release.py run."""
from __future__ import annotations

import argparse
import json
import os
import secrets
import shutil
import subprocess
import tarfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WORK = ROOT / "work"
CLI = os.environ.get("WORKBENCH_EXE", r"D:\Tools\WorkbenchCLI\workbench.exe")
INSTANCE = "i-j6c2t89srk74yg3esis7"


def call(*args: str, timeout: int = 1200) -> dict:
    attempts = 3 if args[0] == "upload" else 1
    for attempt in range(attempts):
        result = subprocess.run([CLI, *args, "-i", INSTANCE, "--output", "json"],
                                capture_output=True, text=True, encoding="utf-8", timeout=timeout)
        if result.returncode == 0 or attempt + 1 == attempts:
            break
        print("Retrying temporary file transfer after transport failure", flush=True)
        time.sleep(2 * (attempt + 1))
    output = result.stdout
    error = result.stderr
    for secret in secret_values():
        output = output.replace(secret, "[REDACTED]")
        error = error.replace(secret, "[REDACTED]")
    # Workbench v1.0.6 upload reports plain-text progress even with --output json.
    if args[0] == "upload":
        if result.returncode:
            raise RuntimeError(f"Workbench upload failed: {error[-1500:]} {output[-1500:]}")
        return {"uploaded": True}
    try:
        data = json.loads(output)
    except json.JSONDecodeError:
        raise RuntimeError(f"Workbench failed ({result.returncode}): {error[-1500:]} {output[-4000:]}")
    if result.returncode or data.get("exit_code", 0):
        raise RuntimeError(f"Remote command failed: {data.get('stderr', '')}\n{data.get('stdout', '')[-4000:]}")
    return data


def secret_values() -> list[str]:
    path = WORK / "demo.env"
    if not path.exists():
        return []
    return [line.split("=", 1)[1] for line in path.read_text().splitlines()
            if "=" in line and any(key in line.split("=", 1)[0] for key in ("PASSWORD", "SECRET", "TOKEN_KEY"))]


def prepare_secrets() -> None:
    path = WORK / "demo.env"
    if path.exists():
        return
    pg, redis, admin = (secrets.token_urlsafe(24) for _ in range(3))
    env = {
        "APP_ENV": "demo", "DEMO_MODE": "1", "BUNNY_MODE": "fake",
        "POSTGRES_PASSWORD": pg, "REDIS_PASSWORD": redis,
        "DATABASE_URL": f"postgresql://minitv:{pg}@postgres:5432/minitv",
        "REDIS_URL": f"redis://:{redis}@redis:6379/0",
        "SEED_ADMIN_USERNAME": "admin", "SEED_ADMIN_PASSWORD": admin,
        "PLAYBACK_CDN_BASE": "http://47.86.26.136", "DEMO_MEDIA_DIR": "/media",
        "CORS_ORIGINS": "http://47.86.26.136", "MODERATION_WORKER": "0",
        "SITE_URL": "http://47.86.26.136", "ADMIN_URL": "http://47.86.26.136/admin/",
        "API_BASE_URL": "http://47.86.26.136",
    }
    for name in ("PLAYBACK_TOKEN_KEY", "IMAGE_TOKEN_KEY", "BUNNY_CALLBACK_SECRET", "PAY_WEBHOOK_SECRET", "MODERATION_KEY_SECRET"):
        env[name] = secrets.token_urlsafe(32)
    path.write_text("\n".join(f"{key}={value}" for key, value in env.items()) + "\n", encoding="utf-8")
    (WORK / "demo-access.txt").write_text(
        f"H5: http://47.86.26.136/\nAdmin: http://47.86.26.136/admin/\n"
        f"Admin username: admin\nAdmin password: {admin}\n"
        "H5 login: choose Try demo account / 进入体验账号\n"
        "Disposable test videos and coins only; no real payments configured.\n", encoding="utf-8")


def package() -> Path:
    for name in ("admin", "h5"):
        if not (ROOT / name / "dist" / "index.html").is_file():
            raise RuntimeError(f"Missing {name} build")
    staging = WORK / "demo-bundle"
    staging.mkdir(exist_ok=True)
    shutil.copytree(ROOT / "backend", staging / "backend", dirs_exist_ok=True,
                    ignore=shutil.ignore_patterns("__pycache__", ".pytest_cache", "*.pyc"))
    shutil.copytree(ROOT / "deploy" / "demo", staging / "deploy" / "demo", dirs_exist_ok=True)
    shutil.copytree(ROOT / "h5" / "dist", staging / "site", dirs_exist_ok=True)
    shutil.copytree(ROOT / "admin" / "dist", staging / "site" / "admin", dirs_exist_ok=True)
    covers = staging / "site" / "demo" / "covers"
    covers.mkdir(parents=True, exist_ok=True)
    for index, color in enumerate(("#8a2846", "#294c75", "#3c406a"), 1):
        (covers / f"{index}.svg").write_text(
            f'<svg xmlns="http://www.w3.org/2000/svg" width="360" height="640" viewBox="0 0 360 640">'
            f'<rect width="360" height="640" fill="{color}"/><circle cx="270" cy="150" r="160" fill="#ffffff" opacity=".08"/>'
            f'<text x="30" y="390" fill="#ffffff" font-size="48" font-family="sans-serif">MiniTV</text>'
            f'<text x="30" y="450" fill="#ffffff" font-size="24" font-family="sans-serif">DEMO {index:02}</text>'
            '<text x="30" y="580" fill="#ffffff" font-size="16" font-family="sans-serif">Sample video / Test only</text></svg>', encoding="utf-8")
    shutil.copyfile(WORK / "demo.env", staging / "demo.env")
    archive = WORK / "minitv-demo.tar.gz"
    with tarfile.open(archive, "w:gz") as out:
        for entry in sorted(staging.iterdir()):
            out.add(entry, arcname=entry.name)
    return archive


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--prepare", action="store_true")
    args = parser.parse_args()
    WORK.mkdir(exist_ok=True)
    prepare_secrets()
    if args.prepare:
        print("Demo credentials prepared locally; values omitted")
        return
    archive = package()
    # The repository release lock is held by the parent process for every transfer.
    print(f"Uploading demo bundle ({archive.stat().st_size // 1024} KiB)", flush=True)
    call("upload", str(archive), "/var/tmp/minitv-demo-release.tar.gz", "--force")
    command = "bash /var/tmp/minitv-demo-installer.sh /var/tmp/minitv-demo-release.tar.gz "
    sha = subprocess.check_output(["git", "rev-parse", "--short", "HEAD"], cwd=ROOT, text=True).strip()
    release = f"{sha}-{secrets.token_hex(4)}"
    call("upload", str(ROOT / "deploy" / "demo" / "install.sh"), "/var/tmp/minitv-demo-installer.sh", "--force")
    print("Starting containers, initializing database and sample videos", flush=True)
    result = call("exec", "-c", command + release, "--timeout", "900")
    print(result.get("stdout", "")[-1500:])
    print("Demo deployment complete", flush=True)


if __name__ == "__main__":
    main()
