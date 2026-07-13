#!/usr/bin/env bash
# Interim VPS deploy — pull, rebuild, publish, restart what changed.
# Run ON the VPS as root: bash scripts/deploy-vps.sh
# Superseded by the Docker/CI-CD setup (task: dockerized deploy) when it lands.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "==> pulling"
BEFORE=$(git rev-parse HEAD)
git pull --ff-only
AFTER=$(git rev-parse HEAD)
[ "$BEFORE" = "$AFTER" ] && echo "    (no new commits)"

echo "==> installing deps"
npm install --no-audit --no-fund

# Art is baked into the client build — make sure it exists (first run only;
# no-op when present. See docs/RUN-REMOTE.md "assets before build").
if [ ! -d assets/mtg ] || [ -z "$(ls -A assets/mtg 2>/dev/null)" ]; then
  echo "==> fetching card art (first run — Scryfall rate-limits; be patient)"
  npm run fetch-art -w @cardinal/mtg
fi

echo "==> building client"
npm run build -w @cardinal/client

echo "==> publishing to /srv/cardinal (caddy-readable)"
mkdir -p /srv/cardinal
rsync -a --delete --chmod=Do+rx,Fo+r client/dist/ /srv/cardinal/

# Restart the match server only when code IT IMPORTS changed — that is
# server/, engine/, protocol/, AND mtg/ (the MTG module moved to a top-level
# workspace 2026-07-12; missing it here left the server validating decks
# against a pre-pull card registry while the freshly built client offered
# the new cards — "deck rejected, unknown card <new card>").
if git diff --name-only "$BEFORE" "$AFTER" | grep -qE '^(server|engine|protocol|mtg)/'; then
  echo "==> server/engine changed — restarting cardinal"
  systemctl restart cardinal
  sleep 1
  systemctl --no-pager --quiet is-active cardinal && echo "    cardinal: active"
else
  echo "==> no server-side changes — cardinal left running"
fi

echo "==> smoke check"
curl -s -o /dev/null -w "    http://localhost/ -> %{http_code}\n" http://localhost/
curl -s -o /dev/null -w "    /healthz        -> %{http_code}\n" http://localhost:4620/healthz
echo "==> done"
