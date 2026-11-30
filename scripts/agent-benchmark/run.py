#!/usr/bin/env python3
"""Run one benchmark condition: python3 run.py <latex|underleaf> <report|resume> <run_name> [--edits]"""
import json, os, re, subprocess, sys, time, pathlib
BENCH = pathlib.Path(__file__).resolve().parent
TALEX = os.environ.get("TALEX", str(pathlib.Path(__file__).resolve().parents[2]))
AGENT = os.environ.get("BENCH_AGENT", "codex")  # "codex" (its configured default model) or "claude"
MODEL = os.environ.get("BENCH_MODEL", "" if AGENT == "codex" else "claude-haiku-5-5")
EFFORT = os.environ.get("BENCH_EFFORT", "" if AGENT == "codex" else "low")
MCP_TOOLS = os.environ.get("BENCH_MCP_TOOLS", "all")  # "core" for `mcp serve --tools core`
DOCS = ("report", "resume", "paper")
LATEX_HINT = {
    "report": "packages include amsmath, graphicx, booktabs, hyperref, cleveref, tikz, pgfplots, tcolorbox, enumitem, geometry",
    "paper": "packages include amsmath, amsthm, graphicx, booktabs, hyperref, cleveref, tikz, pgfplots, listings, biblatex or natbib, multicol",
    "resume": "packages include geometry, enumitem, titlesec, hyperref, fontawesome5, xcolor, tabularx",
}
DONE = {
    "report": "no LaTeX errors and no undefined references",
    "resume": "no LaTeX errors and the PDF is exactly one page",
    "paper": "no LaTeX errors, no undefined references and no undefined citations",
}

def skill_text():
    """The skill `underleaf connect claude` installs, read from the source so runs track the code."""
    import re
    src = (pathlib.Path(TALEX) / "packages/cli/src/commands/skill.ts").read_text()
    return re.search(r"export const UNDERLEAF_SKILL = `(.*?)`\n", src, re.S).group(1).replace("\\`", "`")

def prompts(cond, doc):
    brief = (BENCH / "docs" / f"{doc}.md").read_text()
    edits = (BENCH / "docs" / f"{doc}-edits.md").read_text()
    if cond == "latex":
        sysp = f"You write LaTeX documents. TeX Live is installed (pdflatex, latexmk; {LATEX_HINT[doc]}). Work in the current directory."
        task = (f"{brief}\n\nWrite the document as {doc}.tex in the current directory and compile it to {doc}.pdf. "
                f"You are done when {doc}.pdf builds with {DONE[doc]}. Work efficiently.")
        etask = f"{edits}\n\nThe document is {doc}.tex in the current directory. You are done when {doc}.pdf is rebuilt with {DONE[doc]}. Work efficiently."
    else:
        sysp = skill_text()
        task = (f"{brief}\n\nWrite it as the local Underleaf document {doc}.underleaf in the current directory "
                f"(local scope rootPath: {os.getcwd()}) using the underleaf MCP tools, and render it to {doc}.pdf in the same directory. "
                f"You are done when the document has no error diagnostics and {doc}.pdf is rendered. Work efficiently.")
        etask = f"{edits}\n\nThe document is the local Underleaf document {doc}.underleaf you wrote in {os.getcwd()}. You are done when the document has no error diagnostics and {doc}.pdf in that directory is re-rendered. Work efficiently."
    return sysp, task, etask

def claude(cond, prompt, sysp, resume=None, log=None):
    args = ["claude", "-p", prompt, "--model", MODEL, "--effort", EFFORT, "--output-format", "stream-json", "--verbose",
            "--permission-mode", "dontAsk", "--setting-sources", "local", "--strict-mcp-config", "--disable-slash-commands",
            "--append-system-prompt", sysp, "--max-turns", "80"]
    if cond == "latex":
        args += ["--tools", "Bash,Read,Write,Edit", "--allowedTools", "Read", "Write(./**)", "Edit(./**)", "--settings", json.dumps({"sandbox": {"enabled": True, "autoAllowBashIfSandboxed": True, "allowUnsandboxedCommands": False}})]
    else:
        cfg = {"mcpServers": {"underleaf": {"command": "bun", "args": [f"{TALEX}/packages/cli/src/bin.ts", "mcp", "serve", "--root", os.getcwd(), "--tools", MCP_TOOLS]}}}
        pathlib.Path(".mcp-bench.json").write_text(json.dumps(cfg))
        args += ["--tools", "Read,ListMcpResourcesTool,ReadMcpResourceTool", "--mcp-config", ".mcp-bench.json", "--allowedTools", "mcp__underleaf", "ListMcpResourcesTool", "ReadMcpResourceTool", "Read"]
    if resume: args += ["--resume", resume]
    env = dict(os.environ)
    t0 = time.time()
    with open(log, "w") as f:
        p = subprocess.run(args, stdout=f, stderr=subprocess.STDOUT, env=env, timeout=3600)
    return time.time() - t0

def codex_home():
    """A clean CODEX_HOME per run: the person's sign-in and default model, none of their plugins or MCP servers,
    and the skill `underleaf connect codex` installs (Underleaf condition only)."""
    real = pathlib.Path(os.environ.get("CODEX_HOME", pathlib.Path.home() / ".codex"))
    home = pathlib.Path(".codex-home").resolve()
    home.mkdir(exist_ok=True)
    if not (home / "auth.json").exists(): os.symlink(real / "auth.json", home / "auth.json")
    cfg = []
    if (real / "config.toml").exists():
        for line in (real / "config.toml").read_text().splitlines():
            if line.startswith("["): break
            if re.match(r"(model|model_reasoning_effort|service_tier)\s*=", line): cfg.append(line)
    (home / "config.toml").write_text("\n".join(cfg) + "\n")
    return home

def codex(cond, prompt, sysp, resume=None, log=None):
    home = codex_home()
    toml = json.dumps
    args = ["codex", "exec"] + (["resume"] if resume else []) + ["--json", "--skip-git-repo-check"]
    if MODEL: args += ["-c", f"model={toml(MODEL)}"]
    if EFFORT: args += ["-c", f"model_reasoning_effort={toml(EFFORT)}"]
    if cond == "latex":
        args += ["-c", 'sandbox_mode="workspace-write"', "-c", 'approval_policy="never"']
    else:
        skill = home / "skills" / "underleaf"; skill.mkdir(parents=True, exist_ok=True)
        (skill / "SKILL.md").write_text(skill_text())
        mcp = ["bun", f"{TALEX}/packages/cli/src/bin.ts", "mcp", "serve", "--root", os.getcwd(), "--tools", MCP_TOOLS]
        args += ["-c", 'sandbox_mode="read-only"', "-c", 'approval_policy="never"',
                 "-c", f"mcp_servers.underleaf.command={toml(mcp[0])}",
                 "-c", f"mcp_servers.underleaf.args=[{','.join(toml(a) for a in mcp[1:])}]",
                 "-c", 'mcp_servers.underleaf.default_tools_approval_mode="approve"',
                 "-c", "mcp_servers.underleaf.tool_timeout_sec=300"]
    if resume: args += [resume]
    args += ["-"]
    # Codex has no system-prompt flag: the LaTeX hint goes first in the prompt; the Underleaf skill is installed as a skill.
    text = prompt if (cond != "latex" or resume) else f"{sysp}\n\n{prompt}"
    env = dict(os.environ, CODEX_HOME=str(home))
    t0 = time.time()
    with open(log, "w") as f:
        subprocess.run(args, input=text, stdout=f, stderr=subprocess.STDOUT, env=env, timeout=3600, text=True)
    return time.time() - t0

def main():
    if len(sys.argv) < 4 or sys.argv[1] not in ("latex", "underleaf") or sys.argv[2] not in DOCS:
        sys.exit(__doc__)
    cond, doc, name = sys.argv[1], sys.argv[2], sys.argv[3]
    phases = ["write", "edit"] if "--edits" in sys.argv else ["write"]
    d = pathlib.Path(os.environ.get("BENCH_RUNS", BENCH / "runs")) / name
    d.mkdir(parents=True, exist_ok=True)
    os.chdir(d)
    pathlib.Path("doc").write_text(doc)
    sysp, task, etask = prompts(cond, doc)
    session = None
    for ph in phases:
        log = f"{ph}.jsonl"
        wall = (codex if AGENT == "codex" else claude)(cond, task if ph == "write" else etask, sysp, resume=session, log=log)
        for line in open(log):
            try: ev = json.loads(line)
            except Exception: continue
            if ev.get("type") == "system" and ev.get("session_id"): session = ev["session_id"]
            if ev.get("type") == "thread.started": session = ev["thread_id"]
        pathlib.Path(f"{ph}.wall").write_text(f"{wall:.1f}")
        if os.path.exists(f"{doc}.pdf"):
            subprocess.run(["cp", f"{doc}.pdf", f"{doc}-{ph}.pdf"])
        print(name, doc, ph, f"{wall:.0f}s", flush=True)

main()
