#!/usr/bin/env bash
# Download the pinned sherpa-onnx WASM speaker-diarization bundle and unpack
# the four runtime files into public/wasm/. Idempotent: skips work when the
# files are already present.
set -euo pipefail

VERSION="v1.13.4"
NAME="sherpa-onnx-wasm-simd-${VERSION}-speaker-diarization"
URL="https://github.com/k2-fsa/sherpa-onnx/releases/download/${VERSION}/${NAME}.tar.bz2"
SHA256="5633858f02611ef5b71b6976398304ed5153dcb67d70a092c4b1eb0c967802d9"

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$ROOT/public/wasm"
FILES=(
  sherpa-onnx-speaker-diarization.js
  sherpa-onnx-wasm-main-speaker-diarization.js
  sherpa-onnx-wasm-main-speaker-diarization.wasm
  sherpa-onnx-wasm-main-speaker-diarization.data
)

# Prettified copy of the glue for debugging: upstream ships it
# whitespace-minified but not name-mangled, so formatting alone makes it
# readable. Local-only (public/wasm/ is gitignored).
prettify() {
  local glue="$DEST/sherpa-onnx-wasm-main-speaker-diarization.js"
  local pretty="$DEST/sherpa-onnx-wasm-main-speaker-diarization.pretty.js"
  if [ ! -f "$pretty" ] || [ "$glue" -nt "$pretty" ]; then
    # stdin, not a file arg: prettier 3 respects .gitignore by default and
    # public/wasm/ is ignored, so a file arg is echoed back verbatim
    if bunx prettier --parser babel < "$glue" > "$pretty" 2>/dev/null; then
      echo "wrote $pretty (debugging aid, not served)"
    else
      rm -f "$pretty"
      echo "prettier unavailable, skipped pretty glue" >&2
    fi
  fi
}

missing=0
for f in "${FILES[@]}"; do
  [ -f "$DEST/$f" ] || missing=1
done
if [ "$missing" -eq 0 ]; then
  echo "public/wasm already populated, nothing to do"
  prettify
  exit 0
fi

TARBALL="${TMPDIR:-/tmp}/${NAME}.tar.bz2"
if [ ! -f "$TARBALL" ] || ! echo "$SHA256  $TARBALL" | sha256sum -c --quiet - 2>/dev/null; then
  echo "downloading $URL"
  curl -fL --retry 3 -o "$TARBALL" "$URL"
fi
echo "$SHA256  $TARBALL" | sha256sum -c --quiet -

mkdir -p "$DEST"
for f in "${FILES[@]}"; do
  tar -xjf "$TARBALL" -C "$DEST" --strip-components=2 "./$NAME/$f"
done
echo "unpacked ${#FILES[@]} files into public/wasm/"
prettify
