#!/bin/bash
# Runs the ablation replicates with Antigravity (`agy acp`) through acp-run.mjs:
# reads and edits allowed, commands refused, so nothing builds.
#   bash run.sh [parallel=3]
# Each run gets a fresh depth-1 clone of its snapshot branch (no history) and
# leaves results/<run>/{transcript.jsonl,diff.patch,stderr.log,meta.json}.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
WORK="${EVAL_WORK:-/tmp/ulx-work}"  # away from the harness folder, which holds runs.txt
REPO="${EVAL_REPO:-https://github.com/underleafapp/underleaf.git}"
MODEL="${EVAL_MODEL:-}"  # empty: agy's default model, recorded in the transcript
PAR="${1:-3}"
mkdir -p "$WORK/runs" "$WORK/results"
one() {
  run="$1" task="$2" cond="$3"
  dir="$WORK/runs/$run" out="$WORK/results/$run"
  [ -f "$out/meta.json" ] && return 0
  rm -rf "$dir" "$out"; mkdir -p "$out"
  git clone -q --depth 1 --single-branch -b "eval/agent-docs-$cond" "$REPO" "$dir" || { echo "clone failed $run" >&2; return 1; }
  ( cd "$dir" && rm -rf .git && git init -q && git add -A && git -c user.name=eval -c user.email=eval@local commit -qm base )
  start=$(date +%s)
  if [ "${EVAL_AGENT:-codex}" = codex ]; then bash "$HERE/codex-run.sh" "$dir" "$HERE/$task.txt" "$out/transcript.jsonl" 2> "$out/stderr.log"
  else node "$HERE/acp-run.mjs" "$dir" "$HERE/$task.txt" "$out/transcript.jsonl" "$MODEL" 2> "$out/stderr.log"; fi
  code=$?
  if [ "$code" = 4 ]; then echo "quota reached in $run; stopping" >&2; rm -rf "$dir"; pkill -f acp-run.mjs; kill 0; fi
  ( cd "$dir" && git add -A && git diff --cached --binary > "$out/diff.patch" )
  printf '{"run":"%s","task":"%s","exit":%d,"seconds":%d,"model":"%s"}\n' "$run" "$task" "$code" "$(( $(date +%s) - start ))" "$MODEL" > "$out/meta.json"
  rm -rf "$dir"
  echo "done $run exit=$code"
}
export -f one; export WORK REPO MODEL HERE
# Context checks first (not scored).
for c in a b c; do
  d="$WORK/runs/ctx-$c"; o="$WORK/results/ctx-$c"; [ -f "$o/done" ] && continue; rm -rf "$d"; mkdir -p "$o"
  git clone -q --depth 1 --single-branch -b "eval/agent-docs-$c" "$REPO" "$d" && rm -rf "$d/.git"
  if [ "${EVAL_AGENT:-codex}" = codex ]; then bash "$HERE/codex-run.sh" "$d" "$HERE/context-check.txt" "$o/transcript.jsonl" 2> "$o/stderr.log"
  else node "$HERE/acp-run.mjs" "$d" "$HERE/context-check.txt" "$o/transcript.jsonl" "$MODEL" 2> "$o/stderr.log"; fi
  [ $? = 4 ] && { echo "quota reached in context check" >&2; exit 4; }; touch "$o/done"; rm -rf "$d"
done
xargs -P "$PAR" -L 1 bash -c 'one "$0" "$1" "$2"' < "$HERE/runs.txt"
echo ALL-DONE
