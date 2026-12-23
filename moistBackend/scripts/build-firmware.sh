#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SKETCH="${ROOT}/ESP32_WROOM/src/sketch_mar15a_simulate.ino"
FQBN="${FQBN:-esp32:esp32:esp32}"
VERSION="${1:-v1.0.0}"
CHANNEL="${2:-prod}"
SHA="${3:-$(git -C "$ROOT" rev-parse --short=7 HEAD 2>/dev/null || echo '')}"
OUT_DIR="${ROOT}/firmware_releases"
BUILD_DIR="${OUT_DIR}/.build"

mkdir -p "$OUT_DIR" "$BUILD_DIR"
arduino-cli compile --fqbn "$FQBN" --build-path "$BUILD_DIR" "$SKETCH"

BIN="$(find "$BUILD_DIR" -maxdepth 1 -name '*.bin' ! -name '*.partition.bin' ! -name 'bootloader.bin' | head -n 1)"
if [ -z "$BIN" ]; then
  echo "Compiled .bin not found in $BUILD_DIR" >&2
  exit 1
fi

SUFFIX=""
if [ -n "$SHA" ]; then
  SUFFIX="-${SHA//[^a-f0-9]/}"
fi
DEST="${OUT_DIR}/agrisense-esp32wroom-${VERSION}-${CHANNEL}${SUFFIX}.bin"
cp "$BIN" "$DEST"
echo "$DEST"
