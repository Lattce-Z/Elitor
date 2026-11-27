#!/usr/bin/env bash
# Build the Ubuntu/Debian .deb. Must run on Linux with dpkg + fakeroot.
# Usage: bash scripts/build-linux.sh
set -euo pipefail

cd "$(dirname "$0")/.."

npm_major="$(npm --version | cut -d. -f1)"
if [ "${npm_major:-0}" -lt 10 ]; then
  echo "error: npm >= 10 required (found $(npm --version)); npm 9 skips maker-deb's optional dependency" >&2
  exit 1
fi

if [ "$(uname -s)" != "Linux" ]; then
  echo "error: .deb can only be built on Linux" >&2
  exit 1
fi
if [ "$(uname -m)" != "x86_64" ]; then
  echo "error: this script targets x86_64 only" >&2
  exit 1
fi
for bin in dpkg fakeroot; do
  command -v "$bin" >/dev/null 2>&1 || {
    echo "error: missing '$bin' (apt install dpkg fakeroot)" >&2
    exit 1
  }
done

export ELECTRON_MIRROR="${ELECTRON_MIRROR:-https://npmmirror.com/mirrors/electron/}"

echo "[1/4] Installing dependencies (npm ci)..."
npm ci

echo "[2/4] Type checking..."
npm run lint

echo "[3/4] Packaging linux-x64..."
npx electron-forge make --platform=linux --arch=x64

echo "[4/4] Copying artifact to release..."
mkdir -p release
deb="$(find out/make/deb -name '*.deb' 2>/dev/null | sort | tail -n 1)"
if [ -z "$deb" ]; then
  echo "error: no .deb found under out/make/deb" >&2
  exit 1
fi
cp "$deb" "release/$(basename "$deb")"
sha256sum "release/$(basename "$deb")"

echo "Done: $(pwd)/release/$(basename "$deb")"
echo "Install: sudo apt install ./release/$(basename "$deb")"
