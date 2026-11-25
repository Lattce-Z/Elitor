#!/usr/bin/env bash
# Build the macOS (Apple Silicon) .dmg. Must run on macOS.
# Usage: bash scripts/build-mac.sh
set -euo pipefail

cd "$(dirname "$0")/.."

if [ "$(uname -s)" != "Darwin" ]; then
  echo "error: .dmg can only be built on macOS" >&2
  exit 1
fi
if [ "$(uname -m)" != "arm64" ]; then
  echo "warning: host is not arm64; still producing an arm64 build" >&2
fi

export ELECTRON_MIRROR="${ELECTRON_MIRROR:-https://npmmirror.com/mirrors/electron/}"

echo "[1/4] Installing dependencies (npm ci)..."
npm ci

echo "[2/4] Type checking..."
npm run lint

echo "[3/4] Packaging darwin-arm64..."
npx electron-forge make --platform=darwin --arch=arm64

echo "[4/4] Copying artifact to release..."
mkdir -p release
dmg="$(find out/make -maxdepth 2 -name '*.dmg' | sort | tail -n 1)"
if [ -z "$dmg" ]; then
  echo "error: no .dmg found under out/make" >&2
  exit 1
fi
cp "$dmg" release/Elitor-macOS-arm64.dmg
shasum -a 256 release/Elitor-macOS-arm64.dmg

echo "Done: $(pwd)/release/Elitor-macOS-arm64.dmg"
echo "Unsigned build. First launch: right-click > Open, or run:"
echo "  xattr -dr com.apple.quarantine /Applications/Elitor.app"
