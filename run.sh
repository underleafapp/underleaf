#!/bin/bash
# Runs the ablation replicates with Gemini CLI: edit tools only, no shell.
#   bash run.sh [parallel=3]
# Each run gets a fresh depth-1 clone of its snapshot branch (no history) and
# leaves results/<run>/{transcript.jsonl,diff.patch,stderr.log,meta.json}.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
WORK="${EVAL_WORK:-/tmp/underleaf-eval}"
REPO="${EVAL_REPO:-https://github.com/underleafapp/underleaf.git}"
MODEL="${EVAL_MODEL:-gemini-3.5-flash}"
PAR="${1:-3}"
mkdir -p "$WORK/runs" "$WORK/results"
export GEMINI_CLI_SYSTEM_SETTINGS_PATH="$HERE/gemini-settings.json"
one() {
  run="$1" task="$2" cond="$3"
  dir="$WORK/runs/$run" out="$WORK/results/$run"
  [ -f "$out/meta.json" ] && return 0
  rm -rf "$dir" "$out"; mkdir -p "$out"
  git clone -q --depth 1 --single-branch -b "eval/agent-docs-$cond" "$REPO" "$dir" || { echo "clone failed $run" >&2; return 1; }
  ( cd "$dir" && rm -rf .git && git init -q && git add -A && git -c user.name=eval -c user.email=eval@local commit -qm base )
  start=$(date +%s)
  ( cd "$dir" && perl -e 'alarm 2400; exec @ARGV' gemini -p "$(cat "$HERE/$task.txt")" -m "$MODEL" --approval-mode yolo --skip-trust -o stream-json ) > "$out/transcript.jsonl" 2> "$out/stderr.log"
  code=$?
  ( cd "$dir" && git add -A && git diff --cached --binary > "$out/diff.patch" )
  printf '{"run":"%s","task":"%s","exit":%d,"seconds":%d,"model":"%s"}\n' "$run" "$task" "$code" "$(( $(date +%s) - start ))" "$MODEL" > "$out/meta.json"
  rm -rf "$dir"
  echo "done $run exit=$code"
}
export -f one; export WORK REPO MODEL HERE
xargs -P "$PAR" -L 1 bash -c 'one "$0" "$1" "$2"' < "$HERE/runs.txt"
echo ALL-DONE
