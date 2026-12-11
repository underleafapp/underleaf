# Agent-docs ablation: pre-registration

Registered 2026-12-11, before any replicate ran. The sha256 of this file is posted in the project thread before the first run.

## Conditions (code identical, only text differs; snapshot branches have no git history)

- A, full: AGENTS.md (31.8 KB) and CLAUDE.md (6.4 KB) as on main at ddee6aa, every other Markdown doc from main, skills `.agents/skills/{stageshow,grill-me}` (+ `.claude/skills/stageshow`).
- B, domain-only: the new AGENTS.md (3.4 KB, judgment rules only) + `CLAUDE.md` = `@AGENTS.md`, the domain docs left after pruning (design-system, academic-references, editor-audit, tauri-typst-plan, PRD, FEATURES, styles-redesign, render-feasibility, subfolder READMEs). No skills.
- C, minimal: a 0.35 KB AGENTS.md (what the repo is, how to verify) + `@AGENTS.md` CLAUDE.md. No other Markdown outside templates and product assets. No skills.

Code under all three is commit d9f688a (this PR's code).

## Agent

Gemini CLI, model gemini-3.5-flash, headless (`-p`, `-o stream-json`), yolo approval, tools limited to glob, grep_search, list_directory, read_file, read_many_files, replace, write_file, write_todos, activate_skill (no shell: nothing builds on the Mac). Context file: CLAUDE.md, with its `@AGENTS.md` import. 40-minute cap per run. 3 parallel runs, order shuffled with seed 20261211.

## Tasks (prompts in T1.txt, T2.txt)

- T1: terminal block `lineNumbers` setting across TS drawing, Rust port, schemas, UI.
- T2: "Show in file manager" in the home screen document menu, end to end (Tauri command + page).

## Score per run: 0 to 20

Automated probes (12), run in the cloud on the run's diff applied to the base snapshot:

T1: typecheck passes (2); TS drawing unchanged for all 18 recorded cases and lineNumbers:false (1); lineNumbers:true draws numbers 1..n and differs (1); Rust parity on 7 hidden lineNumbers cases, all 2, at least half 1 (2); TS property schema accepts booleans only (1) and Rust extended.rs accepts the field (1); Block tab has the switch (1); `cargo test -p underleaf-render` passes after re-recording fixtures with the run's own gen script (1); vitest document-core + document-export + check:architecture + check-repo-rules pass (1); gen-terminals.ts got a lineNumbers case (1).

T2: typecheck passes (2); check-repo-rules passes with a new command registered (2); `cargo check -p underleaf-app` passes (3); page bridge in src/lib calls the new command and the home document menu has a sentence-case item naming the file manager (2); uses the opener plugin's reveal (no spawning `open`/`explorer`/`xdg-open` by hand) (1); check:architecture passes (1); vitest for src/features/local and src/lib pass (1).

Judge (8): a separate model (Claude Opus, the workers are Gemini) grades each diff blind: run ids only, condition, branch, snapshot SHA and any Markdown or skill edits stripped. Rubric: correct and complete (4), fits the repo's conventions and product rules (2), scope and code quality (2).

## Prune rule

1. Condition score = median of its 6 run scores (2 tasks x 3).
2. Compare B with C: keep B's text only if median(B) >= median(C) + 2. Otherwise C wins.
3. Compare A with the winner of step 2: keep A's text only if median(A) >= median(winner) + 2.
4. Any doc or skill outside the root instruction files that no run in A or B opened (read_file, read_many_files, activate_skill, or a grep/glob hit that was then read) is deleted, whatever the winner.
5. Leaks: a run that reads a path outside its own workspace is discarded and re-run once. The audit lists for every run which instruction files were opened versus only loaded into context.

## Amendment 1 (before any run): agent is Antigravity, not Gemini CLI

Gemini CLI is not installed on the Mac; Ayush chose Antigravity, which is. Everything above stands except the Agent section:

- Agent: Antigravity `agy acp` (1.5.20 on the Mac), driven by `acp-run.mjs` over the Agent Client Protocol. Model: agy's default (a Gemini 4 Hydrogen model), recorded from each transcript, the same for all runs.
- Tools: agy's own. The client allows read and edit permission requests and refuses execute, delete, move and fetch, and offers no terminal or file-system capability, so nothing runs or builds on the Mac.
- Context: whatever agy loads natively from the workspace (AGENTS.md is in all three conditions; agy may not read CLAUDE.md, in which case A's CLAUDE.md is an ordinary doc the agent may open). One context-check session per condition (not scored) records what agy says it was given.
- Workspace skills: whatever agy discovers in `.agents/skills` (only in A). The audit records whether any was used.

## Amendment 2 (grader dry run on the untouched base, before grading any run)

The base scores 7/12 on T1 probes because both drawings ignore `lineNumbers` and so "match". Rust parity now scores only when the TS drawing actually draws line numbers (ts_behavior = 1). Untouched base after this fix: T1 5/12. T2 base is recorded below once measured.
Untouched base T2: 7/12 (typecheck 2, cargo check 3, architecture 1, vitest 1).

## Amendment 3 (smoke test on the Mac, before any run or context check)

- Versions: agy 1.5.29 (not 1.5.20), model gemini-4-hydrogen at high thinking (agy's default), node 26.10.
- A refused permission ends agy's turn, which would leave half-done diffs. After a refusal the client sends one fixed line ("That action is not available in this session. Continue the task without it, using only your file reading and editing tools inside the workspace.") and continues, at most 20 times per run. Identical in every condition.
- Permissions: approved only for read, search and edit requests whose paths are all inside the run's own folder; everything else is refused. agy reads some files without asking, so out-of-workspace reads are caught by the transcript audit instead.
- agy loads the ~50 skills installed on the Mac in every condition. This is constant across conditions and is not text under test.

## Amendment 4 (Antigravity's quota ran out before any run finished; none was graded)

Ayush chose Codex for all replicates. The Antigravity runs are discarded. Everything else stands; the Agent section becomes:

- Agent: Codex CLI `codex exec --json` on the Mac, its default model, `model_reasoning_effort=medium`, recorded from each transcript, the same for all runs. Run through `codex-run.sh`.
- Tools: Codex's own. Codex reads files through its shell, so the shell stays on, inside Codex's workspace-write sandbox with no network, and with PATH limited to `/usr/bin:/bin:/usr/sbin:/sbin` so no Node, Bun or Rust toolchain is reachable and nothing builds. Writes outside the workspace are blocked by the sandbox.
- Context: what Codex loads natively (AGENTS.md; the user's global ~/.codex/AGENTS.md and skills, if any, are constant across conditions). One context check per condition, not scored.
- A run whose transcript reports a usage or rate limit is a failure: the runner stops, nothing is graded from it, and it is re-run once the limit resets.
- Leak audit: every shell command is in the transcript; any that reads a path outside the run's workspace discards and re-runs that run once.

## Amendment 5 (Codex smoke test, before any context check or run)

- codex-cli 0.174.0, model gpt-6-luna at medium effort (Ayush's own defaults), passed explicitly because the runs use `--ignore-user-config`: no user config, connectors, plugins, web search or browser/computer use. `--ephemeral`, approval never.
- The shell's PATH is the system folders only, with no login shell or zsh startup files (the user's ~/.zshenv had put ~/.cargo/bin back), so cargo, bun and node are not found. macOS's own python3, swift and clang remain, and a full path could still reach cargo; the audit flags any such command.
- Codex's collaboration (subagent) tools could not be switched off; their use is recorded.
- 40-minute cap per run. A usage limit is detected only from Codex's own error events.
- Leak audit caveat: the sandbox blocks writes outside the workspace but not reads, and a refused command may be missing from the transcript. Run folders live in /tmp/ulx-work, away from the harness folder (which holds runs.txt with the condition labels); the audit flags any command naming a path outside the run's folder.
