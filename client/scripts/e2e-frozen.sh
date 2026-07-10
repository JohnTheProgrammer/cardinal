#!/usr/bin/env bash
# ─── Pipelined e2e: freeze the build, test the snapshot, keep editing ─────────
# The e2e scripts test SERVED BUILD OUTPUT, so the unit to freeze is dist/,
# not the source tree: build once, copy dist to a temp snapshot, serve the
# snapshot on its own port, and run the given e2e suites against it. Launch
# this in the background and continue editing source — the run is pinned to
# the frozen copy, so later edits can't contaminate the verdict. Distinct
# ports let several snapshots run side by side (mind SwiftShader: it is
# CPU-bound, so past ~2 concurrent runs they slow each other down).
#
# Usage: scripts/e2e-frozen.sh <port> <suite> [suite...]     (suite = e2e/<suite>.mjs)
# Example: scripts/e2e-frozen.sh 4612 smoke scenario
set -euo pipefail
PORT=$1; shift
SNAP=$(mktemp -d "${TMPDIR:-/tmp}/cgc-frozen-XXXXXX")
# Build DIRECTLY into the snapshot: no shared dist/ → concurrent invocations
# can't race each other, and the build itself is the freeze point.
npx vite build --logLevel error --outDir "$SNAP/dist" --emptyOutDir
npx vite preview --outDir "$SNAP/dist" --port "$PORT" --strictPort >/dev/null 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null; rm -rf "$SNAP"' EXIT
sleep 2.5
status=0
for t in "$@"; do
  echo "== $t (frozen dist @ :$PORT)"
  node "e2e/$t.mjs" "http://localhost:$PORT/" || status=1
done
exit $status
