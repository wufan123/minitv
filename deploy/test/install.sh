#!/usr/bin/env bash
set -euo pipefail
exec > >(tee -a /var/log/minitv-test-install.log) 2>&1
bundle="$1"
release="$2"
umask 077
chmod 600 "$bundle"
export DEBIAN_FRONTEND=noninteractive
if ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1 || ! command -v nginx >/dev/null || ! command -v ffmpeg >/dev/null; then
    apt-get update
    apt-get install -y docker.io docker-compose-v2 nginx ffmpeg curl
fi
systemctl enable --now docker nginx
base=/opt/minitv-test
install -d -m 755 "$base/releases" "$base/media"
mkdir "$base/releases/$release"
tar --no-same-permissions -xzf "$bundle" -C "$base/releases/$release"
target="$base/releases/$release"
chmod 755 "$target"
chmod -R a+rX "$target/site"
if [[ ! -f "$base/.env" ]]; then
    install -m 600 "$target/test.env" "$base/.env"
fi
rm -f "$target/test.env"
ln -s "$base/.env" "$target/.env"
cd "$target"
compose=(docker compose --env-file "$base/.env" -f deploy/test/compose.yml)
"${compose[@]}" build api
"${compose[@]}" up -d postgres redis
"${compose[@]}" run --rm api alembic upgrade head
"${compose[@]}" run --rm api python -m app.seed_admin
"${compose[@]}" run --rm api python -m app.seed_rewards
"${compose[@]}" run --rm api python /app/seed_demo.py
"${compose[@]}" run --rm api pytest -q tests/test_demo_mode.py
for index in 1 2 3; do
    if [[ ! -f "$base/media/sample-$index.mp4" ]]; then
        ffmpeg -hide_banner -loglevel error -f lavfi -i 'testsrc2=size=360x640:rate=12' \
            -t 15 -vf "hue=h=$((index * 45))" -an -c:v libx264 -threads 1 \
            -preset ultrafast -crf 30 -pix_fmt yuv420p -movflags +faststart "$base/media/sample-$index.mp4"
        chmod 644 "$base/media/sample-$index.mp4"
    fi
done
"${compose[@]}" up -d api
healthy=0
for attempt in $(seq 1 45); do
    if curl -fsS http://127.0.0.1:18111/health > /dev/null; then healthy=1; break; fi
    sleep 2
done
if [[ "$healthy" != 1 ]]; then
    "${compose[@]}" logs --tail 30 api
    exit 1
fi
previous=$(readlink "$base/current" || true)
ln -sfn "$target" "$base/current"
install -m 644 deploy/test/nginx.conf /etc/nginx/sites-available/minitv-test
ln -sfn /etc/nginx/sites-available/minitv-test /etc/nginx/sites-enabled/minitv-test
if ! nginx -t; then
    if [[ -n "$previous" ]]; then ln -sfn "$previous" "$base/current"; fi
    exit 1
fi
systemctl reload nginx
curl -fsS http://127.0.0.1:3001/health
curl -fsS http://127.0.0.1:3001/test-version.json
curl -fsS http://127.0.0.1:3001/admin/ >/dev/null
rm -f "$bundle"
printf '\nDevelop test deployment ready on port 3001\n'
