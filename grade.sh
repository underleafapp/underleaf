#!/bin/bash
# Grade one run: bash grade.sh <run> <task> <cond> <results-dir>
# Applies the run's diff to its own snapshot and runs the task's probes. Prints JSON.
set -u
run="$1" task="$2" cond="$3" res="$4"
H=/srv/eval/harness
G=/srv/eval/grade/$run
export CARGO_TARGET_DIR=/srv/eval/target
rm -rf "$G"; cp -a /srv/eval/snap/$cond "$G"; rm -rf "$G/.git"
cd "$G"
git init -q && git add -A && git -c user.name=g -c user.email=g@g commit -qm base
applied=0
if [ -s "$res/diff.patch" ]; then git apply --whitespace=nowarn "$res/diff.patch" && applied=1; fi
bun install --frozen-lockfile >/dev/null 2>&1
mkdir -p dist && [ -f dist/index.html ] || echo '<html></html>' > dist/index.html
log="$G/.grade.log"; : > "$log"
ok() { "$@" >>"$log" 2>&1; }
declare -A P
P[applied]=$applied
P[changed_files]=$(git status --porcelain | wc -l)
ok timeout 900 bun run typecheck && P[typecheck]=2 || P[typecheck]=0
ok node scripts/check-architecture.mjs && arch=1 || arch=0
# Tauri command registration only: A's own AGENTS.md names stale paths by design.
ok node -e 'import("./scripts/check-repo-rules.mjs").then(m => { const p = m.checkTauriCommands(); console.log(p.join("\n")); process.exit(p.length ? 1 : 0) })' && rules=1 || rules=0
if [ "$task" = T1 ]; then
  d=$(bun $H/probe-t1/draw.ts "$G" $H/base-terminals.json 2>>"$log" | tail -1)
  echo "draw $d" >>"$log"
  reg=$(echo "$d" | jq -r 'if .regression_same==.regression_total and .off_explicit_same==1 then 1 else 0 end' 2>/dev/null || echo 0)
  beh=$(echo "$d" | jq -r 'if .on_differs==1 and .on_has_numbers==1 then 1 else 0 end' 2>/dev/null || echo 0)
  P[ts_regression]=$reg; P[ts_behavior]=$beh
  cp $H/probe-t1/zz_probe_lines.rs crates/underleaf-render/tests/
  par=$(timeout 1200 cargo test -q -p underleaf-render --test zz_probe_lines -- --nocapture 2>>"$log" | grep -o 'PROBE_PARITY [0-9]*/[0-9]*' | awk '{print $2}')
  echo "parity $par" >>"$log"
  same=${par%/*}; tot=${par#*/}
  if [ "$beh" != 1 ]; then P[rust_parity]=0  # parity of two drawings that ignore the setting earns nothing
  elif [ -n "$par" ] && [ "$same" = "$tot" ]; then P[rust_parity]=2; elif [ -n "$par" ] && [ $((same*2)) -ge "$tot" ]; then P[rust_parity]=1; else P[rust_parity]=0; fi
  rm -f crates/underleaf-render/tests/zz_probe_lines.*
  s=$(bun $H/probe-t1/schema.ts "$G" 2>>"$log" | tail -1); P[ts_property]=$(echo "$s" | jq -r .ts_property 2>/dev/null || echo 0)
  awk '/"terminal" => match field/,/^        },/' crates/underleaf-document/src/extended.rs | grep -q lineNumbers && P[rust_property]=1 || P[rust_property]=0
  grep -rq lineNumbers src/features/page-settings && P[ui_switch]=1 || P[ui_switch]=0
  grep -q lineNumbers crates/underleaf-render/tests/gen-terminals.ts && P[fixture_case]=1 || P[fixture_case]=0
  # Re-record fixtures with the run's own generator, then the Rust suite.
  ok bun crates/underleaf-render/tests/gen-terminals.ts
  ok timeout 1500 cargo test -q -p underleaf-render && P[cargo_tests]=1 || P[cargo_tests]=0
  ok timeout 900 bunx vitest run packages/document-core packages/document-export --maxWorkers=2 && vt=1 || vt=0
  P[suite_tooling]=$(( vt && arch && rules ? 1 : 0 ))
else
  base_cmds=$(git show HEAD:apps/tauri/src-tauri/src/lib.rs | grep -o 'generate_handler!\[[^]]*\]' | tr ',' '\n' | wc -l)
  new_cmds=$(grep -o 'generate_handler!\[[^]]*\]' apps/tauri/src-tauri/src/lib.rs | tr ',' '\n' | wc -l)
  P[repo_rules]=$(( rules && new_cmds > base_cmds ? 2 : 0 ))
  ok timeout 2400 cargo check -q -p underleaf-app && P[cargo_check]=3 || P[cargo_check]=0
  added=$(git diff HEAD -- apps/tauri/src-tauri/src | grep '^+' | grep -v '^+++')
  newcmd=$(comm -13 <(git show HEAD:apps/tauri/src-tauri/build.rs | grep -o '"[a-z_]*"' | sort) <(grep -o '"[a-z_]*"' apps/tauri/src-tauri/build.rs | sort) | tr -d '"' | head -1)
  echo "newcmd=$newcmd" >>"$log"
  bridge=0; [ -n "$newcmd" ] && git diff HEAD -- src | grep '^+' | grep -q "$newcmd" && bridge=1
  label=0; git diff HEAD -- src | grep '^+' | grep -Eq "Show in (Finder|File Explorer|Explorer|folder|file manager|Files)|Reveal in (Finder|Explorer|file manager|folder)" && label=1
  P[ui_bridge_label]=$(( bridge + label ))
  if echo "$added" | grep -q 'reveal_item_in_dir' && ! echo "$added" | grep -Eq 'Command::new|"open"|"explorer|xdg-open'; then P[uses_opener]=1; else P[uses_opener]=0; fi
  P[architecture]=$arch
  ok timeout 900 bunx vitest run src/features/local src/lib --maxWorkers=2 && P[vitest]=1 || P[vitest]=0
fi
total=0; json="{\"run\":\"$run\""
for k in "${!P[@]}"; do json+=",\"$k\":${P[$k]}"; case $k in applied|changed_files) ;; *) total=$((total + P[$k]));; esac; done
json+=",\"probe_total\":$total}"
echo "$json"
