"""Discover Bunny media resources and configure the ignored local .env.

Read-only unless --apply is supplied. Never prints API keys or passwords.
This does not deploy the API or change a library's webhook unless requested.
"""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import urllib.error
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
API = "https://api.bunny.net"


def read_key(path: Path | None) -> str:
    if path is None:
        key = os.environ.get("BUNNY_API_KEY", "").strip()
    else:
        text = path.read_text(encoding="utf-8-sig").strip()
        matches = re.findall(r"\b[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}\b", text)
        if len(matches) == 1:
            key = matches[0]
        elif len(text.splitlines()) == 1:
            key = text.partition("=")[2].strip() if "=" in text else text
        else:
            raise ValueError("Expected one account API key in the key file")
    if not key:
        raise ValueError("Supply --key-file or BUNNY_API_KEY")
    return key


def request(key: str, path: str, data: dict | None = None):
    req = urllib.request.Request(
        API + path,
        data=json.dumps(data).encode() if data is not None else None,
        method="POST" if data is not None else "GET",
        headers={"AccessKey": key, "Accept": "application/json", "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as response:
            body = response.read()
            return json.loads(body) if body else {}
    except urllib.error.HTTPError as exc:
        # Response bodies can contain resource keys; report only the status.
        raise RuntimeError(f"Bunny {req.method} {path}: HTTP {exc.code}") from None
    except urllib.error.URLError:
        raise RuntimeError("Unable to reach Bunny API") from None


def items(value):
    return value.get("Items", []) if isinstance(value, dict) else value


def hostname(zone: dict) -> str:
    hosts = zone.get("Hostnames") or []
    host = next((x for x in hosts if x.get("IsSystemHostname")), hosts[0] if hosts else None)
    if not host:
        raise RuntimeError("Pull Zone has no delivery hostname")
    return host["Value"]


def write_env(values: dict[str, str]) -> None:
    path = ROOT / ".env"
    ignored = subprocess.run(
        ["git", "check-ignore", "-q", str(path)], cwd=ROOT, capture_output=True,
    )
    if ignored.returncode != 0:
        raise RuntimeError("Refusing to write secrets: .env is not git-ignored")
    original = path.read_text(encoding="utf-8") if path.exists() else (ROOT / ".env.example").read_text(encoding="utf-8")
    output = []
    remaining = dict(values)
    for line in original.splitlines():
        name = line.partition("=")[0].strip()
        if name in values and not line.lstrip().startswith("#"):
            output.append(f"{name}={values[name]}")
            remaining.pop(name, None)
        else:
            output.append(line)
    output.extend(f"{name}={value}" for name, value in remaining.items())
    path.write_text("\n".join(output) + "\n", encoding="utf-8")
    path.chmod(0o600)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--key-file", type=Path)
    parser.add_argument("--library-id", type=int)
    parser.add_argument("--name", default="minitv")
    parser.add_argument("--image-zone", default="minitv-media")
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--webhook-url", help="Only set after the configured API is deployed")
    args = parser.parse_args()
    key = read_key(args.key_file)
    if args.library_id:
        library = request(key, f"/videolibrary/{args.library_id}")
    else:
        libraries = [x for x in items(request(key, "/videolibrary")) if x["Name"] == args.name]
        if len(libraries) != 1:
            raise RuntimeError("Select an existing library with --library-id")
        library = request(key, f"/videolibrary/{libraries[0]['Id']}")
    stores = [x for x in items(request(key, "/storagezone")) if x["Name"] == args.name]
    if len(stores) != 1:
        raise RuntimeError("Create a Storage Zone matching --name first")
    storage = request(key, f"/storagezone/{stores[0]['Id']}")
    stream = request(key, f"/pullzone/{library['PullZoneId']}")
    # The unpaginated list can omit managed Stream zones; retrieve those by ID.
    zones = []
    page = 1
    while True:
        response = request(key, f"/pullzone?page={page}&perPage=1000")
        zones.extend(items(response))
        if not isinstance(response, dict) or not response.get("HasMoreItems"):
            break
        page += 1
    images = [x for x in zones if x.get("Name") == args.image_zone]
    if len(images) > 1:
        raise RuntimeError("Ambiguous image Pull Zone")
    image = request(key, f"/pullzone/{images[0]['Id']}") if images else None
    if image and image.get("StorageZoneId") != storage["Id"]:
        raise RuntimeError("Image Pull Zone points at another Storage Zone")
    print(f"Stream library: {library['Name']} ({library['Id']}), CDN: {hostname(stream)}")
    print(f"Storage: {storage['Name']} ({storage['Id']}), region: {storage['Region']}")
    print(f"Image CDN: {hostname(image) if image else 'not created'}")
    print(f"Video URL authentication: {bool(stream.get('ZoneSecurityEnabled'))}")
    if not args.apply:
        print("Read-only discovery; use --apply to configure resources and local .env.")
        return
    if not image:
        image = request(key, "/pullzone", {
            "Name": args.image_zone, "StorageZoneId": storage["Id"], "OriginType": 2, "Type": 0,
        })
    if not stream.get("ZoneSecurityEnabled"):
        if library.get("VideoCount", 0):
            raise RuntimeError("Existing videos: coordinate CDN authentication before changing live playback")
        request(key, f"/pullzone/{stream['Id']}", {"ZoneSecurityEnabled": True})
        stream = request(key, f"/pullzone/{stream['Id']}")
    if not stream.get("ZoneSecurityEnabled"):
        raise RuntimeError("Bunny did not enable video URL authentication")
    # H5's same-origin referrer policy and native players omit cross-origin
    # Referer headers. Signed URL authentication remains mandatory.
    if stream.get("BlockNoneReferrer"):
        request(key, f"/pullzone/{stream['Id']}", {"BlockNoneReferrer": False})
        stream = request(key, f"/pullzone/{stream['Id']}")
    if not library.get("PlayerTokenAuthenticationEnabled"):
        if library.get("VideoCount", 0):
            raise RuntimeError("Existing videos: coordinate embed authentication before enabling it")
        request(key, f"/videolibrary/{library['Id']}", {"PlayerTokenAuthenticationEnabled": True})
    if library.get("BlockNoneReferrer"):
        request(key, f"/videolibrary/{library['Id']}", {"BlockNoneReferrer": False})
    if stream.get("ZoneSecurityIncludeHashRemoteIP"):
        raise RuntimeError("IP-bound tokens are incompatible with the current player signer")
    # Covers use permanent public URLs; global image token enforcement breaks them.
    if image.get("ZoneSecurityEnabled"):
        raise RuntimeError("Image CDN must allow the project's public cover URLs")
    if not image.get("EnableAccessControlOriginHeader"):
        request(key, f"/pullzone/{image['Id']}", {
            "EnableAccessControlOriginHeader": True,
            "AccessControlOriginHeaderExtensions": ["*"],
        })
        image = request(key, f"/pullzone/{image['Id']}")
    values = {
        "BUNNY_MODE": "real", "BUNNY_API_KEY": key,
        "BUNNY_STREAM_LIBRARY_ID": str(library["Id"]),
        "BUNNY_STREAM_API_KEY": library["ApiKey"],
        "BUNNY_STREAM_READONLY_API_KEY": library["ReadOnlyApiKey"],
        "BUNNY_STREAM_PULL_ZONE_ID": str(stream["Id"]),
        "BUNNY_STREAM_CDN_HOST": hostname(stream),
        "BUNNY_STREAM_TOKEN_KEY": stream["ZoneSecurityKey"],
        "BUNNY_STORAGE_ZONE": storage["Name"],
        "BUNNY_STORAGE_HOST": storage["StorageHostname"],
        "BUNNY_STORAGE_PASSWORD": storage["Password"],
        "BUNNY_STORAGE_READONLY_PASSWORD": storage["ReadOnlyPassword"],
        "BUNNY_IMAGE_PULL_ZONE_ID": str(image["Id"]),
        "BUNNY_IMAGE_CDN_HOST": hostname(image),
        "BUNNY_IMAGE_TOKEN_KEY": image["ZoneSecurityKey"],
    }
    env = ROOT / ".env"
    existing = dict(line.split("=", 1) for line in env.read_text(encoding="utf-8").splitlines()
                    if "=" in line and not line.lstrip().startswith("#")) if env.exists() else {}
    values["BUNNY_CALLBACK_SECRET"] = existing.get("BUNNY_CALLBACK_SECRET") or secrets.token_hex(32)
    if not all(values.values()):
        raise RuntimeError("Bunny returned missing configuration values")
    write_env(values)
    if args.webhook_url:
        if not args.webhook_url.startswith("https://"):
            raise ValueError("Webhook URL must use HTTPS")
        request(key, f"/videolibrary/{library['Id']}", {"WebhookUrl": args.webhook_url})
        updated = request(key, f"/videolibrary/{library['Id']}")
        if updated.get("WebhookUrl") != args.webhook_url:
            raise RuntimeError("Bunny did not retain the requested webhook URL")
    print(f"Configured {len(values)} media variables in ignored .env; no keys printed.")
    print("Public covers/subtitles enabled; video CDN requires signed URLs. API not deployed.")


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, ValueError, OSError) as exc:
        raise SystemExit(str(exc)) from None
