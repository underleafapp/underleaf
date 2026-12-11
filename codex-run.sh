#!/bin/bash
# One Codex run: codex-run.sh <workspace> <prompt-file> <transcript.jsonl>
# Shell commands run in Codex's workspace-write sandbox (no network) with PATH
# limited to the system folders, so no Node, Bun or Rust toolchain can build.
set -u
dir="$1" promptf="$2" out="$3"
CODEX_BIN="${CODEX_BIN:-$(command -v codex)}"
"$CODEX_BIN" exec --json --skip-git-repo-check -C "$dir" \
  --sandbox workspace-write \
  -c 'sandbox_workspace_write.network_access=false' \
  -c 'shell_environment_policy.inherit="core"' \
  -c 'shell_environment_policy.set.PATH="/usr/bin:/bin:/usr/sbin:/sbin"' \
  -c "model_reasoning_effort=\"${EVAL_EFFORT:-medium}\"" \
  ${EVAL_MODEL:+-m "$EVAL_MODEL"} \
  "$(cat "$promptf")" > "$out" 2>&1
code=$?
if grep -qiE "usage limit|rate limit reached|quota" "$out"; then exit 4; fi
exit $code
