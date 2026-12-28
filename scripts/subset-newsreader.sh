#!/usr/bin/env bash
# Rebuilds src/assets/fonts/newsreader-opsz-400.woff2 from the Fontsource package.
# The packaged optical-size file is 139 KB. The site only uses weight 400, so
# pinning that axis and trimming to the glyphs we need brings it to about 42 KB.
# Requires: pip install fonttools brotli
set -euo pipefail
cd "$(dirname "$0")/.."
src=node_modules/@fontsource-variable/newsreader/files/newsreader-latin-opsz-normal.woff2
tmp=$(mktemp --suffix=.ttf)
trap 'rm -f "$tmp"' EXIT
fonttools varLib.instancer "$src" wght=400 -o "$tmp" -q
pyftsubset "$tmp" --flavor=woff2 \
  --unicodes=U+20-7E,U+A0,U+A9,U+B7,U+C0-FF,U+2013,U+2014,U+2018,U+2019,U+201C,U+201D,U+2026,U+2190,U+2192,U+2197 \
  --layout-features=kern,liga,onum,lnum,tnum,ccmp,locl,mark \
  --output-file=src/assets/fonts/newsreader-opsz-400.woff2
