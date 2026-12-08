#!/bin/sh
# Encode frames/ into renders/<tag>_spine-live.mp4 (H.264, 1080×1350, 30 fps, yuv420p, faststart).
# Usage: tools/encode.sh v4.1 [frames-dir]
set -e
cd "$(dirname "$0")/.."
TAG=${1:?tag, e.g. v4.1}
DIR=${2:-frames}
mkdir -p renders
OUT="renders/${TAG}_spine-live.mp4"
if [ -e "$OUT" ]; then echo "refusing to overwrite $OUT (renders are numbered, never replaced)"; exit 1; fi
ffmpeg -v error -y -framerate 30 -i "$DIR/%05d.png" \
  -c:v libx264 -preset slow -crf 15 -pix_fmt yuv420p -profile:v high -level 4.2 \
  -movflags +faststart -r 30 "$OUT"
ffprobe -v error -select_streams v:0 -show_entries stream=width,height,r_frame_rate,nb_frames,codec_name,pix_fmt -show_entries format=duration,size -of compact "$OUT"
echo "$OUT"
