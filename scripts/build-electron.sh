#!/bin/bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
TARGET="${1:-}"

case "$TARGET" in
  snap|mac|win|deb|rpm|linux) ;;
  *)
    echo "Please pass a valid build distribution type (snap, mac, win, deb, rpm, linux)" >&2
    exit 1
    ;;
esac

cd "$ROOT_DIR"

# Stage and verify packages/bruno-app/dist -> packages/bruno-electron/web
node scripts/stage-electron-web.js

# Remove out directory
rm -rf "$ROOT_DIR/packages/bruno-electron/out"

echo "Building ${TARGET} distribution"
npm run "dist:${TARGET}" --workspace=packages/bruno-electron
