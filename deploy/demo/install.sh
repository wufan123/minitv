#!/usr/bin/env bash
set -euo pipefail
exec > >(tee -a /var/log/minitv-demo-install.log) 2>&1
bundle="$1"
release="$2"
umask 077
chmod 600 "$bundle"
base=/opt/minitv-demo
install -d -m 755 "$base/releases" "$base/media"
mkdir "$base/releases/$release"
tar --no-same-permissions -xzf "$bundle" -C "$base/releases/$release"
target="$base/releases/$release"
chmod 755 "$target"
chmod -R a+rX "$target/site"
if [[ ! -f "$base/.env" ]]; then
    install -m 600 "$target/demo.env" "$base/.env"
fi
rm -f "$target/demo.env"
ln -s "$base/.env" "$target/.env"
cd "$target"
compose=(docker compose --env-file "$base/.env" -f deploy/demo/compose.yml)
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
    if curl -fsS http://127.0.0.1:18110/health > /dev/null; then healthy=1; break; fi
    sleep 2
done
if [[ "$healthy" != 1 ]]; then
    "${compose[@]}" logs --tail 30 api
    exit 1
fi
ln -sfn "$target" "$base/current"
install -m 644 deploy/demo/nginx.conf /etc/nginx/sites-available/minitv-demo
ln -sfn /etc/nginx/sites-available/minitv-demo /etc/nginx/sites-enabled/minitv-demo
nginx -t
systemctl reload nginx
for attempt in $(seq 1 10); do
    if curl -fsS -H 'Host: 47.86.26.136' http://127.0.0.1/health; then
        rm -f "$bundle"
        printf '\nDemo deployment ready\n'
        exit 0
    fi
    sleep 1
done
exit 1
