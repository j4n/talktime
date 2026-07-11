#!/usr/bin/env bash
# Build test/fixtures/two-speakers.wav: a 60 s, 16 kHz mono two-speaker
# conversation cut from public-domain LibriVox readings (male: Moby Dick
# read by Stewart Wills; female: Pride and Prejudice read by Karen Savage).
#
# Ground-truth turn layout (seconds), used by test/e2e.html:
#   A (male):   0.0-5.0   13.5-18.5  28.0-33.0  40.0-46.0  55.5-60.0
#   B (female): 6.0-12.0  19.0-27.0  31.0-39.0  47.0-54.0
# B's third turn overlaps A's third turn from 31.0 to 33.0.
# Speech totals: A 25.5 s, B 29.0 s, union 52.5 s, silence 7.5 s.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/test/fixtures/two-speakers.wav"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

A_URL="https://archive.org/download/moby_dick_librivox/mobydick_001_002_melville_64kb.mp3"
B_URL="https://archive.org/download/pride_and_prejudice_librivox/prideandprejudice_01-03_austen_64kb.mp3"

echo "downloading sources"
curl -fL --retry 3 -o "$WORK/a.mp3" "$A_URL"
curl -fL --retry 3 -o "$WORK/b.mp3" "$B_URL"

clip() { # src offset duration out
  ffmpeg -loglevel error -y -ss "$2" -t "$3" -i "$1" \
    -ar 16000 -ac 1 -af dynaudnorm "$4"
}
sil() { # duration out
  ffmpeg -loglevel error -y -f lavfi -i anullsrc=r=16000:cl=mono \
    -t "$1" "$2"
}

# clips: offsets are minutes into each reading, past intro boilerplate
clip "$WORK/a.mp3" 90 5.0 "$WORK/a1.wav"
clip "$WORK/a.mp3" 150 5.0 "$WORK/a2.wav"
clip "$WORK/a.mp3" 210 5.0 "$WORK/a3.wav"
clip "$WORK/a.mp3" 270 6.0 "$WORK/a4.wav"
clip "$WORK/a.mp3" 330 4.5 "$WORK/a5.wav"
clip "$WORK/b.mp3" 90 6.0 "$WORK/b1.wav"
clip "$WORK/b.mp3" 150 8.0 "$WORK/b2.wav"
clip "$WORK/b.mp3" 210 8.0 "$WORK/b3.wav"
clip "$WORK/b.mp3" 270 7.0 "$WORK/b4.wav"

# track A: turn starts at 0.0, 13.5, 28.0, 40.0, 55.5
sil 8.5 "$WORK/sa1.wav"
sil 9.5 "$WORK/sa2.wav"
sil 7.0 "$WORK/sa3.wav"
sil 9.5 "$WORK/sa4.wav"
# track B: turn starts at 6.0, 19.0, 31.0, 47.0
sil 6.0 "$WORK/sb0.wav"
sil 7.0 "$WORK/sb1.wav"
sil 4.0 "$WORK/sb2.wav"
sil 8.0 "$WORK/sb3.wav"
sil 6.0 "$WORK/sb4.wav"

concat() { # listfile out
  ffmpeg -loglevel error -y -f concat -safe 0 -i "$1" -c copy "$2"
}
{
  for f in a1 sa1 a2 sa2 a3 sa3 a4 sa4 a5; do
    echo "file '$WORK/$f.wav'"
  done
} > "$WORK/lista.txt"
{
  for f in sb0 b1 sb1 b2 sb2 b3 sb3 b4 sb4; do
    echo "file '$WORK/$f.wav'"
  done
} > "$WORK/listb.txt"
concat "$WORK/lista.txt" "$WORK/tracka.wav"
concat "$WORK/listb.txt" "$WORK/trackb.wav"

mkdir -p "$(dirname "$OUT")"
ffmpeg -loglevel error -y -i "$WORK/tracka.wav" -i "$WORK/trackb.wav" \
  -filter_complex "amix=inputs=2:dropout_transition=0,volume=2,atrim=0:60" \
  -ar 16000 -ac 1 "$OUT"
echo "wrote $OUT"
ffprobe -v error -show_entries format=duration -of csv=p=0 "$OUT"
