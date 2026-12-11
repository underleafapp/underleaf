#!/bin/bash
# One Codex run: codex-run.sh <workspace> <prompt-file> <transcript.jsonl>
# No user config, connectors, plugins or web. Shell runs in the
# workspace-write sandbox, no network, writes only inside the workspace.
set -u
dir="$1" promptf="$2" out="$3"
CODEX_BIN="${CODEX_BIN:-$(command -v codex)}"
perl -e 'alarm 2400; exec @ARGV' "$CODEX_BIN" exec --json --ephemeral --ignore-user-config --skip-git-repo-check -C "$dir" \
  --sandbox workspace-write \
  --disable apps --disable plugins --disable multi_agent --disable browser_use --disable browser_use_external --disable computer_use \
  -c 'approval_policy="never"' -c 'web_search="disabled"' \
  -c 'sandbox_workspace_write.network_access=false' \
  -c 'sandbox_workspace_write.exclude_slash_tmp=true' \
  -c 'sandbox_workspace_write.exclude_tmpdir_env_var=true' \
  -c 'allow_login_shell=false' \
  -c 'shell_environment_policy.inherit="core"' \
  -c 'shell_environment_policy.set={PATH="/usr/bin:/bin:/usr/sbin:/sbin",ZDOTDIR="/var/empty"}' \
  -c "model_reasoning_effort=\"${EVAL_EFFORT:-medium}\"" \
  -m "${EVAL_MODEL:-gpt-6-luna}" \
  "$(cat "$promptf")" < /dev/null > "$out" 2> "$out.stderr"
code=$?
# Only Codex's own error events count, never repository text in command output.
if grep -E '^\{"type":"(error|turn\.failed)"' "$out" | grep -qiE "usage limit|rate limit|quota"; then exit 4; fi
exit $code
