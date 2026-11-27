#!/usr/bin/env bash
# Contact sheet of a recorded scene on white: scripts/sheet.sh <scene> <out.png> [every=20]
set -e
dir="$(dirname "$0")/../public/clips/$1"
every=${3:-20}
ffmpeg -loglevel error -y -framerate 30 -i "$dir/%04d.png" -vf "select='not(mod(n\,$every))',scale=330:-1,pad=iw+10:ih+10:5:5:white,tile=5x2:color=white" -frames:v 1 -update 1 "$2"
