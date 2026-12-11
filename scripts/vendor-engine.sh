#!/usr/bin/env bash
# Vendors the published engine build into vendor/stage (no build step needed to serve the site).
# Usage: scripts/vendor-engine.sh [version]
set -euo pipefail
VERSION="${1:-0.89.32}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
cd "$WORK"
npm pack --silent "@holtjs/stage@${VERSION}" >/dev/null 2>&1
tar xzf holtjs-stage-*.tgz
rm -rf "$ROOT/vendor/stage"
mkdir -p "$ROOT/vendor/stage"
cp package/dist/*.js "$ROOT/vendor/stage/"
cp package/LICENSE package/NOTICE "$ROOT/vendor/stage/"
echo "${VERSION}" > "$ROOT/vendor/stage/VERSION"
echo "vendored @holtjs/stage@${VERSION} -> vendor/stage"
