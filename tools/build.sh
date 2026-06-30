#!/usr/bin/env bash
# Build a Chrome Web Store upload zip into dist/.
set -euo pipefail
cd "$(dirname "$0")/.."

node tools/generate-icons.js

OUT="dist/rtl-flipper.zip"
mkdir -p dist
rm -f "$OUT"

zip -r "$OUT" \
  manifest.json \
  background.js \
  content.js \
  popup.html \
  popup.js \
  icons \
  -x '*.DS_Store'

echo
echo "Built $OUT"
unzip -l "$OUT"
