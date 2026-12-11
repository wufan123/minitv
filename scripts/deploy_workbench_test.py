"""Deploy develop to the isolated :3001 test stack, inside release.py run."""
from __future__ import annotations

import argparse
import base64
import datetime
import gzip
import hashlib
import hmac
import json
import os
from pathlib import Path
import secrets
import shutil
import subprocess
import tarfile
import time
import urllib.parse
import urllib.request
import uuid

ROOT = Path(__file__).resolve().parents[1]
WORK = ROOT / "work" / "aliyun-test"
INSTANCE = "i-5ts855rfiw9x8u2q1h4t"
REGION = "ap-southeast-6"
PROFILE = "aliyun-intl"
URL = "http://8.220.191.169:3001"
CLI = os.environ.get("WORKBENCH_EXE", r"D:\Tools\WorkbenchCLI\workbench.exe")


def call(*args: str, timeout: int = 1200) -> dict:
    if os.environ.get("MINITV_DEPLOY_LOCAL") == "1":
        if args[0] == "upload":
            destination = Path(args[2])
            if not str(destination).startswith("/var/tmp/minitv-"):
                raise RuntimeError("Unexpected local deployment upload destination")
            shutil.copyfile(args[1], destination)
            destination.chmod(0o600)
            return {"uploaded": True}
        if args[0] != "exec":
            raise RuntimeError("Unsupported local deployment operation")
        limit = int(args[args.index("--timeout") + 1]) if "--timeout" in args else timeout
        proc = subprocess.run(["bash", "-lc", args[args.index("-c") + 1]], capture_output=True,
                              text=True, encoding="utf-8", timeout=limit)
        if proc.returncode:
            raise RuntimeError((proc.stdout + proc.stderr)[-5000:])
        return {"stdout": proc.stdout, "stderr": proc.stderr, "exit_code": 0}
    for attempt in range(3 if args[0] == "upload" else 1):
        proc = subprocess.run([CLI, *args, "-P", PROFILE, "-r", REGION,
                               "-i", INSTANCE, "-o", "json"], capture_output=True,
                              text=True, encoding="utf-8", timeout=timeout)
        if proc.returncode == 0:
            break
        time.sleep(2)
    output = proc.stdout + proc.stderr
    for env in (WORK / "test.env", ROOT / ".env"):
        if not env.exists():
            continue
        for line in env.read_text(encoding="utf-8-sig").splitlines():
            key, _, value = line.partition("=")
            if value and any(word in key for word in ("PASSWORD", "SECRET", "KEY", "DATABASE_URL", "REDIS_URL")):
                output = output.replace(value, "[REDACTED]")
    if proc.returncode:
        try:
            failure = json.loads(output)
            detail = failure.get("stdout", "") + failure.get("stderr", "")
        except (ValueError, AttributeError):
            detail = output
        raise RuntimeError(detail[-5000:] or "Workbench command failed without output")
    if args[0] == "upload":
        return {"uploaded": True}
    data = json.loads(proc.stdout)
    if data.get("exit_code", 0):
        raise RuntimeError(output[-5000:])
    return data


def prepare() -> None:
    WORK.mkdir(parents=True, exist_ok=True)
    env = WORK / "test.env"
    if env.exists():
        return
    if os.environ.get("MINITV_DEPLOY_LOCAL") == "1":
        server_env = Path("/opt/minitv-test/.env")
        if not server_env.is_file():
            raise RuntimeError("Bootstrap the test environment before enabling the CI runner")
        shutil.copyfile(server_env, env)
        env.chmod(0o600)
        return
    pg, redis, admin = (secrets.token_urlsafe(24) for _ in range(3))
    values = {
        "APP_ENV": "demo", "DEMO_MODE": "1", "BUNNY_MODE": "fake",
        "POSTGRES_PASSWORD": pg, "REDIS_PASSWORD": redis,
        "DATABASE_URL": f"postgresql://minitv:{pg}@postgres:5432/minitv",
        "REDIS_URL": f"redis://:{redis}@redis:6379/0",
        "SEED_ADMIN_USERNAME": "admin", "SEED_ADMIN_PASSWORD": admin,
        "PLAYBACK_CDN_BASE": URL, "DEMO_MEDIA_DIR": "/media",
        "CORS_ORIGINS": URL, "MODERATION_WORKER": "0",
        "SITE_URL": URL, "ADMIN_URL": URL + "/admin/", "API_BASE_URL": URL,
    }
    for key in ("PLAYBACK_TOKEN_KEY", "IMAGE_TOKEN_KEY", "BUNNY_CALLBACK_SECRET",
                "PAY_WEBHOOK_SECRET", "MODERATION_KEY_SECRET"):
        values[key] = secrets.token_urlsafe(32)
    env.write_text("".join(f"{key}={value}\n" for key, value in values.items()), encoding="utf-8")
    (WORK / "access.txt").write_text(
        f"H5: {URL}/\nAdmin: {URL}/admin/\nUsername: admin\nPassword: {admin}\n",
        encoding="utf-8")


def package() -> Path:
    staging = WORK / ("bundle-" + secrets.token_hex(4))
    staging.mkdir()
    # Only committed backend/deployment sources belong in the release archive.
    source = WORK / "source.tar"
    with source.open("wb") as stream:
        subprocess.run(["git", "archive", "HEAD", "backend", "deploy"],
                       cwd=ROOT, stdout=stream, check=True)
    with tarfile.open(source) as archive:
        archive.extractall(staging, filter="data")
    for name, destination in (("h5", staging / "site"), ("admin", staging / "site" / "admin")):
        dist = ROOT / name / "dist"
        if not (dist / "index.html").is_file():
            raise RuntimeError(f"Build {name} first")
        shutil.copytree(dist, destination)
    covers = staging / "site" / "demo" / "covers"
    covers.mkdir(parents=True)
    for index, color in enumerate(("#8a2846", "#294c75", "#3c406a"), 1):
        (covers / f"{index}.svg").write_text(
            f'<svg xmlns="http://www.w3.org/2000/svg" width="360" height="640">'
            f'<rect width="360" height="640" fill="{color}"/>'
            f'<text x="30" y="400" fill="white" font-size="36">MiniTV Test {index}</text></svg>')
    shutil.copyfile(WORK / "test.env", staging / "test.env")
    sha = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    (staging / "site" / "test-version.json").write_text(json.dumps({"branch": "develop", "sha": sha}))
    for asset in (staging / "site").rglob("*"):
        if asset.suffix in (".js", ".css"):
            asset.with_suffix(asset.suffix + ".gz").write_bytes(gzip.compress(asset.read_bytes(), mtime=0))
    bundle = WORK / "minitv-test.tar.gz"
    with tarfile.open(bundle, "w:gz") as archive:
        for entry in staging.iterdir():
            archive.add(entry, arcname=entry.name)
    return bundle


def ecs(action: str, _attempt: int = 0, **extra: str) -> dict:
    config = json.loads((Path.home() / ".workbench" / "config.json").read_text())
    credentials = config["profiles"][PROFILE]
    params = {"Action": action, "Version": "2014-05-26", "Format": "JSON",
              "RegionId": REGION, "AccessKeyId": credentials["access_key_id"],
              "SignatureMethod": "HMAC-SHA1", "SignatureVersion": "1.0",
              "SignatureNonce": str(uuid.uuid4()),
              "Timestamp": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), **extra}
    quote = lambda value: urllib.parse.quote(str(value), safe="~")
    query = "&".join(quote(key) + "=" + quote(params[key]) for key in sorted(params))
    signature = base64.b64encode(hmac.new((credentials["access_key_secret"] + "&").encode(),
                                         ("GET&%2F&" + quote(query)).encode(), hashlib.sha1).digest()).decode()
    try:
        with urllib.request.urlopen(f"https://ecs.{REGION}.aliyuncs.com/?{query}&Signature={quote(signature)}", timeout=30) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        result = json.load(error)
        raise RuntimeError(f"ECS {action}: {result.get('Code')}: {result.get('Message')}") from None
    except (urllib.error.URLError, TimeoutError):
        if _attempt >= 2:
            raise
        print(f"Retrying ECS {action} after network failure", flush=True)
        time.sleep(2 * (_attempt + 1))
        return ecs(action, _attempt + 1, **extra)


def open_test_port() -> None:
    if os.environ.get("MINITV_DEPLOY_LOCAL") == "1":
        print("CI reuses the existing test port; public access will be verified", flush=True)
        return
    instance = ecs("DescribeInstanceAttribute", InstanceId=INSTANCE)
    groups = instance["SecurityGroupIds"]["SecurityGroupId"]
    if not groups:
        raise RuntimeError("Instance has no security group")
    for group in groups:
        rules = ecs("DescribeSecurityGroupAttribute", SecurityGroupId=group)["Permissions"]["Permission"]
        if any(rule.get("IpProtocol", "").lower() == "tcp" and rule.get("PortRange") == "3001/3001"
               and rule.get("SourceCidrIp") == "0.0.0.0/0" and rule.get("Policy") == "Accept"
               and rule.get("Direction", "ingress") == "ingress" for rule in rules):
            print("Test port security-group rule already present", flush=True)
            return
    ecs("AuthorizeSecurityGroup", SecurityGroupId=groups[0], IpProtocol="tcp",
        PortRange="3001/3001", SourceCidrIp="0.0.0.0/0", Policy="accept",
        Description="MiniTV develop test HTTP port 3001")
    print("Authorized TCP 3001 for the test environment", flush=True)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--prepare", action="store_true")
    parser.add_argument("--verify-via-workbench", action="store_true", help="Verify the existing test listener from the server")
    parser.add_argument("--media-dir", type=Path, help="Replace sample-1/2/3.mp4 from this directory")
    args = parser.parse_args()
    branch = subprocess.check_output(["git", "branch", "--show-current"], cwd=ROOT, text=True).strip()
    if branch != "develop":
        raise RuntimeError("Test deployment must use the develop branch")
    prepare()
    if args.prepare:
        print("Test credentials prepared locally; values omitted")
        return
    # The parent release.py process holds the shared lock for all remote writes.
    bundle = package()
    name = subprocess.check_output(["git", "rev-parse", "--short", "HEAD"], cwd=ROOT, text=True).strip() + "-" + secrets.token_hex(4)
    print(f"Uploading test release ({bundle.stat().st_size // 1024} KiB)", flush=True)
    call("upload", str(bundle), "/var/tmp/minitv-test.tar.gz", "--force")
    call("upload", str(ROOT / "deploy" / "test" / "install.sh"), "/var/tmp/minitv-test-install.sh", "--force")
    print("Installing test stack; remote log: /var/log/minitv-test-install.log", flush=True)
    result = call("exec", "-c", f"bash /var/tmp/minitv-test-install.sh /var/tmp/minitv-test.tar.gz {name}", "--timeout", "1800", timeout=1900)
    print(result.get("stdout", "")[-2500:], flush=True)
    if args.media_dir:
        from replace_workbench_test_media import replace_samples
        replace_samples(args.media_dir)
    open_test_port()
    if args.verify_via_workbench:
        code = (
            "import json,urllib.request;"
            "health=json.load(urllib.request.urlopen('http://127.0.0.1:3001/health',timeout=15));"
            "version=json.load(urllib.request.urlopen('http://127.0.0.1:3001/test-version.json',timeout=15));"
            "print(json.dumps({'health':health,'version':version}))"
        )
        result = call("exec", "-c", "python3 - <<'PY'\n" + code + "\nPY", "--timeout", "60")
        served = json.loads(result["stdout"])
        sha = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
        if served["health"].get("status") != "ok" or served["version"] != {"branch": "develop", "sha": sha}:
            raise RuntimeError("Test endpoint does not serve the healthy deployed commit")
        print(f"Test deployment verified via Workbench: {URL}", flush=True)
        return
    for attempt in range(5):
        try:
            with urllib.request.urlopen(URL + "/health", timeout=15) as response:
                health = json.load(response)
                if health.get("status") != "ok":
                    raise RuntimeError(f"Test health check failed: {health}")
            with urllib.request.urlopen(URL + "/test-version.json", timeout=15) as response:
                version = json.load(response)
            sha = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
            if version != {"branch": "develop", "sha": sha}:
                raise RuntimeError("Public test endpoint does not serve the deployed commit")
            break
        except (urllib.error.URLError, TimeoutError):
            if attempt == 4:
                raise
            time.sleep(2)
    print(f"Test deployment ready: {URL}", flush=True)


if __name__ == "__main__":
    main()
